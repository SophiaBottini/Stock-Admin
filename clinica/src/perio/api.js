// Alivia Perio en la nube: lecturas y escrituras contra su proyecto de Supabase
import { supabase } from '../lib/supabase.js';
import { normalizeChart } from '../lib/perio.js';

const must = ({ data, error }) => { if (error) throw error; return data; };

export const getMe = async () => must(await supabase.rpc('perio_me'));
export const getPlans = async () => must(await supabase.from('perio_plans').select('*').order('sort'));
export const updateProfile = async (p) => must(await supabase.rpc('perio_update_profile', {
  full_name: p.full_name || '', kind: p.kind || 'estudiante', institution: p.institution || '', license: p.license || '',
}));
export const listPayments = async () => must(await supabase.from('perio_payments').select('id,amount,status,paid_at').order('created_at', { ascending: false }).limit(24));

export const listPatients = async () => must(await supabase.from('perio_patients')
  .select('id,name,note,created_at,perio_exams(count)').order('created_at', { ascending: false }))
  .map((p) => ({ ...p, examCount: p.perio_exams?.[0]?.count || 0 }));
export const addPatient = async (name, note = '') => must(await supabase.from('perio_patients').insert({ name, note }).select('id,name,note,created_at').single());
export const removePatient = async (id) => must(await supabase.from('perio_patients').delete().eq('id', id));
export const loadExams = async (patientId) => must(await supabase.from('perio_exams')
  .select('id,date,chart').eq('patient_id', patientId).order('date', { ascending: false }).order('created_at', { ascending: false }))
  .map((e) => ({ ...e, chart: normalizeChart(e.chart, e.date) }));

// Guarda solo lo que cambió: los nuevos se insertan, los editados se actualizan y los quitados se borran
export async function saveExams(patientId, prev, next) {
  const before = new Map(prev.map((e) => [e.id, e]));
  const ids = new Set(next.map((e) => e.id));
  for (const e of next) {
    const old = before.get(e.id);
    if (!old) must(await supabase.from('perio_exams').insert({ id: e.id, patient_id: patientId, date: e.date, chart: e.chart }));
    else if (old !== e) must(await supabase.from('perio_exams').update({ date: e.date, chart: e.chart }).eq('id', e.id));
  }
  const gone = prev.filter((e) => !ids.has(e.id)).map((e) => e.id);
  if (gone.length) must(await supabase.from('perio_exams').delete().in('id', gone));
}

// Funciones del servidor (cobro con Mercado Pago). Devuelven el mensaje de error en castellano.
async function call(name, body) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let msg = 'No se pudo completar. Probá de nuevo en un rato.';
    try { msg = (await error.context.json()).error || msg; } catch { /* sin detalle */ }
    throw new Error(msg);
  }
  return data;
}
export const subscribe = (plan, payerEmail) => call('perio-suscribir', { plan, payer_email: payerEmail });
export const cancelSubscription = () => call('perio-cancelar', {});

export const isLimit = (e) => /LIMITE_PLAN/.test(e?.message || '');
export const limitText = (e) => (e?.message || '').replace(/^.*LIMITE_PLAN:\s*/, '').replace(/^tu/, 'Tu');
