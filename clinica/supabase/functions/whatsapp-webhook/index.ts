// Supabase Edge Function: recibe de Meta los estados de entrega y las respuestas de los pacientes
// (Confirmo / No puedo ir / BAJA) y actualiza el turno.
// Secretos: WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_TOKEN, WHATSAPP_PHONE_ID
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handleWebhook, verifySignature, whatsapp } from '../_shared/reminders.js';

Deno.serve(async (req) => {
  const url = new URL(req.url);
  // Verificación inicial que hace Meta al configurar el webhook
  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe'
      && url.searchParams.get('hub.verify_token') === Deno.env.get('WHATSAPP_VERIFY_TOKEN');
    return ok ? new Response(url.searchParams.get('hub.challenge') || '') : new Response('No autorizado', { status: 403 });
  }
  if (req.method !== 'POST') return new Response('Método no permitido', { status: 405 });

  const raw = await req.text();
  if (!(await verifySignature(raw, req.headers.get('x-hub-signature-256'), Deno.env.get('WHATSAPP_APP_SECRET')))) {
    return new Response('Firma inválida', { status: 401 });
  }
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const wa = whatsapp({
    token: Deno.env.get('WHATSAPP_TOKEN')!,
    phoneId: Deno.env.get('WHATSAPP_PHONE_ID')!,
    version: Deno.env.get('WHATSAPP_API_VERSION') || 'v24.0',
    apiUrl: Deno.env.get('WHATSAPP_API_URL') || undefined,
  });
  try {
    await handleWebhook({ db, wa, payload: JSON.parse(raw) });
  } catch (e) {
    console.error(e); // Igual respondemos 200: si no, Meta reintenta el mismo aviso muchas veces
  }
  return new Response('ok');
});
