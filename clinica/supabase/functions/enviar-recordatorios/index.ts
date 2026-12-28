// Supabase Edge Function: manda los recordatorios de turno que correspondan.
// La llama pg_cron cada 15 minutos (ver supabase/recordatorios.sql).
// Secretos: CRON_SECRET, WHATSAPP_TOKEN, WHATSAPP_PHONE_ID (opcionales: WHATSAPP_TEMPLATE, WHATSAPP_LANG, WHATSAPP_API_VERSION)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendDue, whatsapp } from '../_shared/reminders.js';

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('No autorizado', { status: 401 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const wa = whatsapp({
    token: Deno.env.get('WHATSAPP_TOKEN')!,
    phoneId: Deno.env.get('WHATSAPP_PHONE_ID')!,
    template: Deno.env.get('WHATSAPP_TEMPLATE') || 'recordatorio_turno',
    lang: Deno.env.get('WHATSAPP_LANG') || 'es_AR',
    version: Deno.env.get('WHATSAPP_API_VERSION') || 'v24.0',
    apiUrl: Deno.env.get('WHATSAPP_API_URL') || undefined,
  });
  try {
    const result = await sendDue({ db, wa });
    return Response.json(result);
  } catch (e) {
    console.error(e);
    return Response.json({ error: String((e as Error)?.message || e) }, { status: 500 });
  }
});
