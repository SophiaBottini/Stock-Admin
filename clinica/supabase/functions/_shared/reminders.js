import { activeSession, clinicForNumber, runBot } from './bot-server.js';
// Lógica de los recordatorios automáticos. La usan las Edge Functions
// enviar-recordatorios y whatsapp-webhook. No depende de Deno: se prueba con Node.
import { dayLabel, normalizePhone } from './phone.js';

// Plantilla que hay que dar de alta (y que Meta apruebe) en WhatsApp Manager. Ver README.
export const TEMPLATE_BODY =
  'Hola {{1}}, te recordamos tu turno en {{2}} el {{3}} a las {{4}} con {{5}}. ¿Nos confirmás si venís?';

// Cliente mínimo de la API de WhatsApp Cloud (Meta)
export function whatsapp({ token, phoneId, version = 'v24.0', apiUrl = 'https://graph.facebook.com', template = 'recordatorio_turno', lang = 'es_AR', fetchImpl = fetch }) {
  async function post(body) {
    const res = await fetchImpl(`${apiUrl}/${version}/${phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error?.error_data?.details || j.error?.message || `WhatsApp respondió ${res.status}`);
    return j.messages?.[0]?.id || null;
  }
  return {
    sendTemplate: (to, v) => post({
      to, type: 'template',
      template: {
        name: template, language: { code: lang },
        components: [
          { type: 'body', parameters: [v.patient, v.clinic, v.date, v.time, v.professional].map((text) => ({ type: 'text', text: String(text || '-') })) },
          { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'CONFIRMAR' }] },
          { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: 'CANCELAR' }] },
        ],
      },
    }),
    sendText: (to, text) => post({ to, type: 'text', text: { body: text } }),
    send: (payload) => post(payload), // mensajes del bot: texto, botones o lista (ver bot-server.js)
  };
}

const must = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

// Manda los recordatorios que correspondan ahora. db = cliente de Supabase con service_role.
export async function sendDue({ db, wa }) {
  const due = must(await db.rpc('due_reminders'));
  const out = { due: due.length, sent: 0, failed: 0, skipped: 0 };
  for (const r of due) {
    if (!must(await db.rpc('claim_reminder', { appt: r.appointment_id }))) { out.skipped += 1; continue; }
    const first = String(r.patient_name).trim().split(/\s+/)[0];
    const v = { patient: first, clinic: r.clinic_name, date: dayLabel(r.day), time: String(r.start_time).slice(0, 5), professional: r.professional_name };
    const params = [v.patient, v.clinic, v.date, v.time, v.professional];
    const body = TEMPLATE_BODY.replace(/\{\{(\d)\}\}/g, (m, n) => params[n - 1]);
    const phone = normalizePhone(r.phone);
    const result = { appt: r.appointment_id, ok: false, provider_id: null, phone: phone || '', body, err: null };
    if (!phone) {
      result.err = `Teléfono inválido: "${r.phone}". Cargalo con código de área, por ejemplo 11 5555-0000.`;
    } else {
      try {
        result.provider_id = await wa.sendTemplate(phone, v);
        result.ok = true;
      } catch (e) {
        result.err = e.message;
      }
    }
    must(await db.rpc('reminder_result', result));
    out[result.ok ? 'sent' : 'failed'] += 1;
  }
  return out;
}

// Qué quiso decir el paciente
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
export function classify(payload, text) {
  if (payload === 'CONFIRMAR') return 'confirm';
  if (payload === 'CANCELAR') return 'cancel';
  const t = plain(text);
  if (/\b(baja|stop|no me manden|no quiero (recibir|mas))\b/.test(t)) return 'stop';
  if (/^(no\b|no puedo|cancel|anul|no voy)/.test(t)) return 'cancel';
  if (/^(si\b|sii|confirm|ok\b|dale|voy|ahi estare|perfecto|listo)/.test(t)) return 'confirm';
  return 'text';
}

function replyFor(action, applied, clinic, phone) {
  const contact = phone ? ` al ${phone}` : '';
  if (action === 'stop') return 'Listo, no te vamos a mandar más recordatorios por WhatsApp.';
  if (action === 'confirm' && applied) return '¡Gracias por confirmar! Te esperamos.';
  if (action === 'cancel' && applied) return `Listo, cancelamos tu turno en ${clinic}. Para sacar otro, comunicate con la clínica${contact}.`;
  return `Gracias por tu mensaje. Este número solo envía recordatorios: para consultas o cambios comunicate con ${clinic}${contact}.`;
}

// Procesa lo que manda Meta al webhook: estados de entrega y respuestas de pacientes
export async function handleWebhook({ db, wa, payload }) {
  const out = { statuses: 0, replies: 0, bot: 0, errors: [] };
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      for (const st of v.statuses || []) {
        must(await db.rpc('reminder_status', { pid: st.id, st: st.status, err: st.errors?.[0]?.title || null }));
        out.statuses += 1;
      }
      // Clínica dueña del número que recibió el mensaje, si tiene el bot de turnos prendido
      const clinic = v.metadata?.phone_number_id ? await clinicForNumber(db, v.metadata.phone_number_id).catch(() => null) : null;
      const botOn = !!clinic?.bot_enabled;
      for (const msg of v.messages || []) {
        const replyId = msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id || '';
        const text = msg.button?.text || msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || msg.text?.body || '';
        const payloadBtn = msg.button?.payload || (['CONFIRMAR', 'CANCELAR'].includes(replyId) ? replyId : '');
        const action = classify(payloadBtn, text);
        // A mitad de una charla con el bot, todo va al bot (salvo los botones del recordatorio)
        const session = botOn && !payloadBtn ? await activeSession(db, clinic.id, msg.from).catch(() => null) : null;
        const toBot = () => runBot({ db, wa, clinic, from: msg.from, input: { id: replyId && !payloadBtn ? replyId : '', text } })
          .then(() => { out.bot += 1; }).catch((e) => { out.errors.push(String(e.message || e)); });
        if (session?.inFlow || (botOn && replyId && !payloadBtn)) { await toBot(); continue; }
        const rows = action === 'text' && botOn ? [] : must(await db.rpc('reminder_reply', {
          p_context: msg.context?.id || null, p_from: msg.from, p_action: action, p_body: text || `[${msg.type}]`, p_provider: msg.id,
        }));
        const row = rows?.[0];
        if (!row) { if (botOn) await toBot(); continue; }
        out.replies += 1;
        await wa.sendText(msg.from, replyFor(action, row.applied, row.clinic_name, row.clinic_phone)).catch(() => {});
      }
    }
  }
  return out;
}

// Verifica que el aviso venga de Meta (firma HMAC-SHA256 con el App Secret)
export async function verifySignature(raw, header, secret) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
  const got = header.slice(7);
  if (got.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i += 1) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
