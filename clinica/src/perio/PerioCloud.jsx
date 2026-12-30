import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import PerioExams from '../components/PerioExams.jsx';
import Icon from '../components/Icon.jsx';
import PerioApp from '../pages/PerioApp.jsx';
import { errorMessage, supabase } from '../lib/supabase.js';
import { todayISO, uid } from '../store.jsx';
import * as api from './api.js';
import { normalizeChart } from '../lib/perio.js';

// Alivia Perio como producto con cuentas y suscripción mensual (estudiantes y profesionales).
// Se publica sola (VITE_APP=perio) con su propio proyecto de Supabase.

const LOCAL_KEY = 'alivia-perio-v1'; // datos de la versión sin cuenta, para subirlos a la nube
const origin = () => window.location.origin;
const money = (n) => `$${Number(n || 0).toLocaleString('es-AR')}`;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' }) : '');
const FEATURE_TEXT = {
  perio: 'Periodontograma por voz',
  historial: 'Varios periodontogramas por paciente y evolución',
  pdf: 'Imprimir y guardar en PDF',
  membrete: 'Tu nombre y matrícula en el PDF',
  exportar: 'Bajar todos tus datos',
};
const NEED = { historial: 'tener varios periodontogramas por paciente', pdf: 'imprimir o guardar en PDF', patients: 'sumar más pacientes', exportar: 'bajar tus datos' };

// ───────── Sesión y cuenta ─────────
const Ctx = createContext(null);
const usePerio = () => useContext(Ctx);

function PerioProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = cargando
  const [me, setMe] = useState(null);
  const [recovering, setRecovering] = useState(false);
  const refresh = useCallback(async () => { const m = await api.getMe(); setMe(m); return m; }, []);
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => { if (alive) setSession(data.session); });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setTimeout(() => { if (alive) setSession(s); }, 0);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);
  useEffect(() => { if (session) refresh().catch(() => setMe(null)); else setMe(null); }, [session?.user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = {
    session, user: session?.user || null, me, refresh, recovering, setRecovering,
    has: (f) => !!me?.features?.includes(f),
    signOut: async () => { await supabase.auth.signOut(); setSession(null); },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function Brand({ to = '/' }) {
  return <Link to={to} className="brand pp-brand"><span className="brand-mark"><Icon name="tooth" size={18} /></span><strong>Alivia <span>Perio</span></strong></Link>;
}
function Loading() { return <div className="auth-screen"><div className="spinner" aria-label="Cargando" /></div>; }

function RequireSession({ children }) {
  const { session, me } = usePerio();
  const loc = useLocation();
  if (session === undefined || (session && !me)) return <Loading />;
  if (!session) return <Navigate to={`/ingresar?volver=${encodeURIComponent(loc.pathname)}`} replace />;
  return children;
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = (fn) => async (e) => {
    e?.preventDefault?.();
    setBusy(true); setError('');
    try { await fn(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

// ───────── Planes ─────────
function usePlans() {
  const [plans, setPlans] = useState(null);
  useEffect(() => { api.getPlans().then(setPlans).catch(() => setPlans([])); }, []);
  return plans;
}

function PlanCards({ plans, current, onChoose, busy }) {
  if (!plans) return <div className="spinner" aria-label="Cargando planes" />;
  return (
    <div className="pp-plans">
      {plans.map((p) => (
        <article key={p.id} className={`card pp-plan ${p.id === 'estudiante' ? 'pp-plan-hl' : ''}`}>
          {p.id === 'estudiante' && <span className="chip pp-tag">El más elegido</span>}
          <h3>{p.name}</h3>
          <p className="muted">{p.tagline}</p>
          <p className="pp-price">{Number(p.price_ars) > 0 ? <>{money(p.price_ars)}<small> /mes</small></> : 'Gratis'}</p>
          <ul>
            <li><Icon name="check" size={14} /> {p.max_patients ? `Hasta ${p.max_patients} pacientes` : 'Pacientes ilimitados'}</li>
            {p.features.map((f) => FEATURE_TEXT[f] && <li key={f}><Icon name="check" size={14} /> {FEATURE_TEXT[f]}</li>)}
            <li><Icon name="check" size={14} /> Guardado en la nube, desde el celu o la compu</li>
          </ul>
          {onChoose && (current === p.id
            ? <button type="button" className="btn" disabled>Tu plan</button>
            : <button type="button" className={`btn ${p.id === 'estudiante' ? 'btn-primary' : ''}`} disabled={busy} onClick={() => onChoose(p)}>
                {Number(p.price_ars) > 0 ? `Elegir ${p.name}` : 'Empezar gratis'}
              </button>)}
        </article>
      ))}
    </div>
  );
}

// ───────── Inicio (sin sesión) ─────────
function Home() {
  const { session } = usePerio();
  const plans = usePlans();
  const nav = useNavigate();
  if (session) return <Navigate to="/app" replace />;
  return (
    <div className="pp-home">
      <header className="pp-top"><Brand /><div className="spacer" /><Link to="/ingresar" className="btn btn-ghost">Ingresar</Link><Link to="/registro" className="btn btn-primary">Crear cuenta gratis</Link></header>
      <section className="pp-hero">
        <span className="chip">Para estudiantes y odontólogos</span>
        <h1>El periodontograma <em>se arma solo</em> mientras dictás</h1>
        <p className="muted">Decís los valores en voz alta mientras sondeás: profundidad, margen, sangrado, movilidad y furcación. Gráfico, índices y PDF al instante, guardado en la nube.</p>
        <div className="pp-cta"><Link to="/registro" className="btn btn-primary">Crear cuenta gratis <Icon name="arrowright" size={14} /></Link><Link to="/probar" className="btn">Probar sin cuenta</Link></div>
      </section>
      <section className="pp-section"><h2>Planes</h2><PlanCards plans={plans} onChoose={() => nav('/registro')} /></section>
      <footer className="pp-foot muted small">Alivia Perio · Cardo Software · Los pagos se procesan con Mercado Pago</footer>
    </div>
  );
}

// ───────── Cuenta: registro, ingreso, recuperar ─────────
function Shell({ title, subtitle, children, foot }) {
  return (
    <div className="auth-screen">
      <div className="auth-card"><Brand /><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}{children}</div>
      {foot && <p className="auth-foot">{foot}</p>}
    </div>
  );
}

function Signup() {
  const { session } = usePerio();
  const [f, setF] = useState({ full_name: '', kind: 'estudiante', email: '', password: '', terms: false });
  const [sent, setSent] = useState(false);
  const { busy, error, setError, run } = useSubmit();
  if (session) return <Navigate to="/app" replace />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = run(async () => {
    if (f.full_name.trim().length < 2) { setError('Escribí tu nombre.'); return; }
    if (f.password.length < 8) { setError('La contraseña tiene que tener al menos 8 caracteres.'); return; }
    if (!f.terms) { setError('Tenés que aceptar los términos.'); return; }
    const { data, error: e } = await supabase.auth.signUp({
      email: f.email.trim(), password: f.password,
      options: { data: { full_name: f.full_name.trim(), kind: f.kind }, emailRedirectTo: `${origin()}/app` },
    });
    if (e) throw e;
    if (!data.session) setSent(true);
  });
  if (sent) return <Shell title="Revisá tu mail" subtitle={`Te mandamos un link a ${f.email} para confirmar tu cuenta. Después entrás directo.`} foot={<Link to="/ingresar">Ya la confirmé: ingresar</Link>} />;
  return (
    <Shell title="Creá tu cuenta" subtitle="Empezás gratis, sin tarjeta." foot={<>¿Ya tenés cuenta? <Link to="/ingresar">Ingresar</Link></>}>
      <form className="form" onSubmit={submit}>
        <label>Nombre y apellido<input value={f.full_name} onChange={set('full_name')} autoComplete="name" required /></label>
        <div className="pp-seg" role="radiogroup" aria-label="Sos">
          {[['estudiante', 'Estudiante'], ['profesional', 'Odontólogo/a']].map(([v, l]) => (
            <label key={v} className={f.kind === v ? 'on' : ''}><input type="radio" name="kind" value={v} checked={f.kind === v} onChange={set('kind')} />{l}</label>
          ))}
        </div>
        <label>Mail<input type="email" value={f.email} onChange={set('email')} autoComplete="email" required /></label>
        <label>Contraseña<input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" minLength={8} required /></label>
        <label className="pp-check"><input type="checkbox" checked={f.terms} onChange={set('terms')} /> Acepto los términos y la política de privacidad. Los datos de pacientes los cargo con su consentimiento.</label>
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Creando…' : 'Crear cuenta'}</button>
      </form>
    </Shell>
  );
}

function Login() {
  const { session } = usePerio();
  const loc = useLocation();
  const back = new URLSearchParams(loc.search).get('volver') || '/app';
  const [f, setF] = useState({ email: '', password: '' });
  const { busy, error, run } = useSubmit();
  if (session) return <Navigate to={back.startsWith('/') ? back : '/app'} replace />;
  const submit = run(async () => {
    const { error: e } = await supabase.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
    if (e) throw e;
  });
  return (
    <Shell title="Ingresar" foot={<>¿No tenés cuenta? <Link to="/registro">Creala gratis</Link></>}>
      <form className="form" onSubmit={submit}>
        <label>Mail<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" required /></label>
        <label>Contraseña<input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="current-password" required /></label>
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        <Link to="/recuperar" className="small">Me olvidé la contraseña</Link>
      </form>
    </Shell>
  );
}

function Forgot() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();
  const submit = run(async () => {
    const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${origin()}/nueva-clave` });
    if (e) throw e;
    setSent(true);
  });
  if (sent) return <Shell title="Revisá tu mail" subtitle="Si hay una cuenta con ese mail, te llega un link para elegir una contraseña nueva." foot={<Link to="/ingresar">Volver a ingresar</Link>} />;
  return (
    <Shell title="Recuperar contraseña" foot={<Link to="/ingresar">Volver</Link>}>
      <form className="form" onSubmit={submit}>
        <label>Mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>Mandarme el link</button>
      </form>
    </Shell>
  );
}

function NewPassword() {
  const { session, setRecovering } = usePerio();
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const { busy, error, setError, run } = useSubmit();
  if (session === undefined) return <Loading />;
  if (!session) return <Navigate to="/recuperar" replace />;
  const submit = run(async () => {
    if (pw.length < 8) { setError('La contraseña tiene que tener al menos 8 caracteres.'); return; }
    const { error: e } = await supabase.auth.updateUser({ password: pw });
    if (e) throw e;
    setRecovering(false); nav('/app');
  });
  return (
    <Shell title="Elegí una contraseña nueva">
      <form className="form" onSubmit={submit}>
        <label>Contraseña nueva<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" minLength={8} required /></label>
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>Guardar</button>
      </form>
    </Shell>
  );
}

// ───────── Barra de la app ─────────
function PlanChip() {
  const { me } = usePerio();
  if (!me) return null;
  const name = { gratis: 'Gratis', estudiante: 'Estudiante', profesional: 'Profesional' }[me.effective_plan] || me.effective_plan;
  return <Link to="/planes" className={`chip pp-chip-${me.effective_plan}`}>Plan {name}</Link>;
}

function Top() {
  const { signOut, me } = usePerio();
  return (
    <header className="pp-top no-print">
      <Brand to="/app" />
      <PlanChip />
      <div className="spacer" />
      <nav className="pp-nav">
        <Link to="/app">Pacientes</Link>
        <Link to="/planes">Planes</Link>
        <Link to="/cuenta">{me?.full_name?.split(' ')[0] || 'Mi cuenta'}</Link>
        <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { await signOut(); window.location.replace('/'); }} title="Salir"><Icon name="logout" size={14} /></button>
      </nav>
    </header>
  );
}

function StatusBanner() {
  const { me } = usePerio();
  if (!me) return null;
  if (me.status === 'paused') return <div className="pp-banner pp-banner-red no-print">Mercado Pago no pudo cobrar tu suscripción. Revisá tu medio de pago en Mercado Pago para no perder tu plan.</div>;
  if (me.status === 'cancelled' && me.effective_plan !== 'gratis') return <div className="pp-banner no-print">Diste de baja tu suscripción. Tu plan sigue hasta el {fmtDate(me.period_end)}. <Link to="/planes">Volver a suscribirme</Link></div>;
  return null;
}

function Upsell({ need, onClose }) {
  return (
    <div className="modal-scrim" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal card pp-upsell" onClick={(e) => e.stopPropagation()}>
        <Icon name="lock" size={22} />
        <h3>Esto viene con un plan pago</h3>
        <p className="muted">Para {NEED[need] || 'usar esto'} pasá al plan Estudiante o Profesional. Se cobra cada mes con Mercado Pago y lo das de baja cuando quieras.</p>
        <div className="pp-cta"><Link to="/planes" className="btn btn-primary">Ver planes</Link><button type="button" className="btn btn-ghost" onClick={onClose}>Ahora no</button></div>
      </div>
    </div>
  );
}

// ───────── La herramienta, guardando en la nube ─────────
function readLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(LOCAL_KEY));
    return Array.isArray(d) ? d.filter((p) => p.name !== 'Paciente de ejemplo' && (p.exams?.length || p.name)) : [];
  } catch { return []; }
}

function Workspace() {
  const { me, refresh, has } = usePerio();
  const [patients, setPatients] = useState(null);
  const [sel, setSel] = useState(null);
  const [exams, setExams] = useState(null);
  const [name, setName] = useState('');
  const [upsell, setUpsell] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState('');
  const [local, setLocal] = useState(readLocal);
  const examsRef = useRef([]);
  const queue = useRef(Promise.resolve());

  const loadPatients = useCallback(async () => {
    const list = await api.listPatients();
    setPatients(list);
    setSel((s) => (s && list.some((p) => p.id === s) ? s : list[0]?.id || null));
  }, []);
  useEffect(() => { loadPatients().catch((e) => setError(errorMessage(e))); }, [loadPatients]);
  useEffect(() => {
    if (!sel) { setExams([]); examsRef.current = []; return; }
    setExams(null);
    api.loadExams(sel).then((list) => { examsRef.current = list; setExams(list); }).catch((e) => setError(errorMessage(e)));
  }, [sel]);

  const fail = (e) => { if (api.isLimit(e)) setUpsell(/paciente/.test(e.message) && /hasta/.test(e.message) ? 'patients' : 'historial'); else setError(errorMessage(e)); };

  const add = async (e) => {
    e.preventDefault();
    const n = name.trim(); if (!n) return;
    setError('');
    try { const p = await api.addPatient(n); setName(''); setPatients((l) => [{ ...p, examCount: 0 }, ...l]); setSel(p.id); refresh(); } catch (err) { fail(err); }
  };
  const remove = async (p) => {
    if (!window.confirm(`¿Borrar a ${p.name} y sus periodontogramas? No se puede deshacer.`)) return;
    try { await api.removePatient(p.id); await loadPatients(); refresh(); } catch (err) { setError(errorMessage(err)); }
  };
  // Cada cambio se guarda en orden; si falla, se vuelve a lo último guardado
  const change = (next) => {
    const pid = sel; const prev = examsRef.current;
    examsRef.current = next; setExams(next); setSaving('Guardando…');
    queue.current = queue.current.then(async () => {
      try {
        await api.saveExams(pid, prev, next);
        setSaving('Guardado en la nube');
        setPatients((l) => l.map((p) => (p.id === pid ? { ...p, examCount: next.length } : p)));
      } catch (err) {
        examsRef.current = prev; setExams(prev); setSaving(''); fail(err);
      }
    });
  };

  // Sube los pacientes de la versión sin cuenta (los de este navegador)
  const importLocal = async () => {
    setError('');
    try {
      for (const p of local) {
        const created = await api.addPatient(p.name.slice(0, 120), (p.note || '').slice(0, 500));
        const list = (p.exams || []).slice(0, has('historial') ? undefined : 1).map((e) => ({ id: uid(), date: e.date || todayISO(), chart: normalizeChart(e.chart, e.date) }));
        if (list.length) await api.saveExams(created.id, [], list);
      }
      localStorage.removeItem(LOCAL_KEY); setLocal([]);
      await loadPatients(); refresh();
    } catch (err) { await loadPatients(); fail(err); }
  };

  const current = patients?.find((p) => p.id === sel);
  const printHeader = has('membrete') && me ? (
    <div><strong>{me.full_name}</strong>{me.license && <> · Mat. {me.license}</>}{me.institution && <> · {me.institution}</>}<br />Paciente: {current?.name}</div>
  ) : null;

  return (
    <div className="perio-app">
      <Top />
      <StatusBanner />
      {local.length > 0 && (
        <div className="pp-banner no-print">
          Tenés {local.length} paciente{local.length > 1 ? 's' : ''} guardado{local.length > 1 ? 's' : ''} en este navegador de cuando lo usaste sin cuenta.
          <button type="button" className="btn btn-sm btn-primary" onClick={importLocal}>Subirlos a mi cuenta</button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setLocal([])}>Ahora no</button>
        </div>
      )}
      {error && <p className="form-error no-print">{error}</p>}
      <div className="perio-app-body">
        <aside className="card perio-patients no-print">
          <form onSubmit={add} className="perio-add">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del paciente" aria-label="Nombre del paciente" maxLength={120} />
            <button className="btn btn-primary btn-sm" type="submit"><Icon name="plus" size={13} /> Agregar</button>
          </form>
          {patients === null ? <div className="spinner" aria-label="Cargando" /> : (
            <ul>
              {patients.map((p) => (
                <li key={p.id} className={p.id === sel ? 'on' : ''}>
                  <button type="button" onClick={() => setSel(p.id)}><strong>{p.name}</strong><small>{p.examCount ? `${p.examCount} periodontograma${p.examCount > 1 ? 's' : ''}` : 'Sin periodontograma'}</small></button>
                  <button type="button" className="btn btn-ghost btn-sm" title="Borrar paciente" onClick={() => remove(p)}>×</button>
                </li>
              ))}
            </ul>
          )}
          {me?.max_patients && <p className="muted small">{me.patients} de {me.max_patients} pacientes del plan Gratis. <Link to="/planes">Pasar a ilimitado</Link></p>}
          {saving && <p className="muted small pp-saving">{saving}</p>}
        </aside>
        <main>
          {!current ? <div className="card perio-empty"><p>Agregá un paciente para empezar.</p></div>
            : exams === null ? <div className="card perio-empty"><div className="spinner" aria-label="Cargando" /></div>
            : (
              <PerioExams key={current.id} exams={exams} title={current.name} today={todayISO()} onChange={change}
                canHistory={has('historial')} onLimit={setUpsell}
                onPrint={() => (has('pdf') ? window.print() : setUpsell('pdf'))} printHeader={printHeader} />
            )}
        </main>
      </div>
      {upsell && <Upsell need={upsell} onClose={() => setUpsell(null)} />}
    </div>
  );
}

// ───────── Planes y pago ─────────
function PlansPage() {
  const { me, user, refresh } = usePerio();
  const plans = usePlans();
  const [choice, setChoice] = useState(null);
  const [payer, setPayer] = useState(user?.email || '');
  const [done, setDone] = useState('');
  const { busy, error, setError, run } = useSubmit();
  const paying = me?.status === 'authorized' && me.plan !== 'gratis';
  const pay = run(async () => {
    const r = await api.subscribe(choice.id, payer.trim());
    if (r.init_point) { window.location.assign(r.init_point); return; }
    await refresh(); setChoice(null); setDone(`Listo: ya estás en el plan ${choice.name}.`);
  });
  return (
    <div className="perio-app">
      <Top />
      <section className="pp-section">
        <h2>Elegí tu plan</h2>
        <p className="muted">Se cobra cada mes con Mercado Pago (tarjeta de crédito o débito). Lo das de baja cuando quieras desde Mi cuenta.</p>
        {done && <p className="pp-banner">{done}</p>}
        <PlanCards plans={plans} current={me?.effective_plan} busy={busy}
          onChoose={(p) => { setError(''); if (Number(p.price_ars) > 0) setChoice(p); }} />
      </section>
      {choice && (
        <div className="modal-scrim" role="dialog" aria-modal="true" onClick={() => setChoice(null)}>
          <form className="modal card pp-upsell form" onClick={(e) => e.stopPropagation()} onSubmit={pay}>
            <h3>Plan {choice.name} · {money(choice.price_ars)} por mes</h3>
            {paying ? <p className="muted">Ya pagás una suscripción: el cambio es inmediato y desde el próximo cobro pagás el precio nuevo.</p> : (
              <>
                <p className="muted">Te llevamos a Mercado Pago para cargar la tarjeta. Usá el mail de tu cuenta de Mercado Pago.</p>
                <label>Mail de Mercado Pago<input type="email" value={payer} onChange={(e) => setPayer(e.target.value)} required /></label>
              </>
            )}
            {error && <p className="form-error">{error}</p>}
            <div className="pp-cta"><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Un momento…' : paying ? 'Cambiar de plan' : 'Ir a pagar'}</button><button type="button" className="btn btn-ghost" onClick={() => setChoice(null)}>Cancelar</button></div>
          </form>
        </div>
      )}
    </div>
  );
}

// Vuelta de Mercado Pago: espera el aviso de pago (llega al servidor en unos segundos)
function PaymentReturn() {
  const { refresh } = usePerio();
  const [state, setState] = useState('wait');
  useEffect(() => {
    let alive = true; let n = 0;
    const tick = async () => {
      n += 1;
      try {
        const m = await refresh();
        if (!alive) return;
        if (m.status === 'authorized' && m.effective_plan !== 'gratis') { setState('ok'); return; }
      } catch { /* reintenta */ }
      if (n >= 20) { setState('slow'); return; }
      setTimeout(() => alive && tick(), 3000);
    };
    tick();
    return () => { alive = false; };
  }, [refresh]);
  return (
    <div className="perio-app"><Top />
      <section className="card pp-pay">
        {state === 'wait' && <><div className="spinner" aria-label="Esperando" /><h2>Confirmando tu pago…</h2><p className="muted">Mercado Pago nos avisa en unos segundos.</p></>}
        {state === 'ok' && <><Icon name="check" size={28} /><h2>¡Listo! Tu plan ya está activo</h2><Link to="/app" className="btn btn-primary">Ir a mis pacientes</Link></>}
        {state === 'slow' && <><h2>Todavía no nos llegó la confirmación</h2><p className="muted">Si completaste el pago, se activa solo en unos minutos. Si no, podés volver a intentarlo.</p><div className="pp-cta"><Link to="/app" className="btn btn-primary">Ir a mis pacientes</Link><Link to="/planes" className="btn">Ver planes</Link></div></>}
      </section>
    </div>
  );
}

function AccountPage() {
  const { me, user, refresh, has } = usePerio();
  const [f, setF] = useState(null);
  const [payments, setPayments] = useState([]);
  const [msg, setMsg] = useState('');
  const { busy, error, run } = useSubmit();
  useEffect(() => { if (me && !f) setF({ full_name: me.full_name, kind: me.kind, institution: me.institution, license: me.license }); }, [me, f]);
  useEffect(() => { api.listPayments().then(setPayments).catch(() => {}); }, []);
  const save = run(async () => { await api.updateProfile(f); await refresh(); setMsg('Datos guardados.'); });
  const cancel = run(async () => {
    if (!window.confirm('¿Dar de baja tu suscripción? No se te cobra más y tu plan sigue hasta fin del período pago.')) return;
    await api.cancelSubscription(); await refresh(); setMsg('Suscripción dada de baja.');
  });
  const exportAll = run(async () => {
    const list = await api.listPatients();
    const full = [];
    for (const p of list) full.push({ name: p.name, note: p.note, exams: await api.loadExams(p.id) });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ exportado: new Date().toISOString(), pacientes: full }, null, 2)], { type: 'application/json' }));
    a.download = `alivia-perio-${todayISO()}.json`; a.click();
  });
  if (!f) return <Loading />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const planName = { gratis: 'Gratis', estudiante: 'Estudiante', profesional: 'Profesional' };
  return (
    <div className="perio-app"><Top />
      <div className="pp-account">
        <section className="card card-pad">
          <h3>Tus datos</h3>
          <form className="form" onSubmit={save}>
            <label>Nombre y apellido<input value={f.full_name} onChange={set('full_name')} maxLength={120} /></label>
            <label>Sos<select className="select" value={f.kind} onChange={set('kind')}><option value="estudiante">Estudiante</option><option value="profesional">Odontólogo/a</option></select></label>
            <label>{f.kind === 'estudiante' ? 'Facultad' : 'Consultorio'}<input value={f.institution} onChange={set('institution')} maxLength={160} /></label>
            {f.kind === 'profesional' && <label>Matrícula<input value={f.license} onChange={set('license')} maxLength={40} /></label>}
            <p className="muted small">Mail: {user?.email}</p>
            <button className="btn btn-primary" type="submit" disabled={busy}>Guardar</button>
          </form>
        </section>
        <section className="card card-pad">
          <h3>Tu suscripción</h3>
          <p>Plan <strong>{planName[me.effective_plan]}</strong>
            {me.status === 'authorized' && me.period_end && <> · próximo cobro: {fmtDate(me.period_end)}</>}
            {me.status === 'cancelled' && me.effective_plan !== 'gratis' && <> · dado de baja, sigue hasta el {fmtDate(me.period_end)}</>}
            {me.status === 'pending' && <> · esperando la confirmación del pago</>}
            {me.status === 'paused' && <> · Mercado Pago no pudo cobrar</>}
          </p>
          <div className="pp-cta">
            <Link to="/planes" className="btn">{me.effective_plan === 'gratis' ? 'Ver planes' : 'Cambiar de plan'}</Link>
            {['authorized', 'paused'].includes(me.status) && <button type="button" className="btn btn-ghost" onClick={cancel} disabled={busy}>Dar de baja</button>}
            {has('exportar') && <button type="button" className="btn btn-ghost" onClick={exportAll} disabled={busy}><Icon name="download" size={13} /> Bajar mis datos</button>}
          </div>
          {payments.length > 0 && (
            <table className="table"><thead><tr><th>Fecha</th><th>Monto</th><th>Estado</th></tr></thead>
              <tbody>{payments.map((p) => <tr key={p.id}><td>{fmtDate(p.paid_at)}</td><td>{money(p.amount)}</td><td>{p.status === 'approved' ? 'Pagado' : p.status}</td></tr>)}</tbody></table>
          )}
        </section>
        {msg && <p className="pp-banner">{msg}</p>}
        {error && <p className="form-error">{error}</p>}
      </div>
    </div>
  );
}

function Recovery() {
  const { recovering } = usePerio();
  const loc = useLocation();
  if (recovering && loc.pathname !== '/nueva-clave') return <Navigate to="/nueva-clave" replace />;
  return null;
}

export default function PerioCloud() {
  const routes = useMemo(() => (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/probar" element={<PerioApp />} />
      <Route path="/registro" element={<Signup />} />
      <Route path="/ingresar" element={<Login />} />
      <Route path="/recuperar" element={<Forgot />} />
      <Route path="/nueva-clave" element={<NewPassword />} />
      <Route path="/app" element={<RequireSession><Workspace /></RequireSession>} />
      <Route path="/planes" element={<RequireSession><PlansPage /></RequireSession>} />
      <Route path="/pago" element={<RequireSession><PaymentReturn /></RequireSession>} />
      <Route path="/cuenta" element={<RequireSession><AccountPage /></RequireSession>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  ), []);
  return <PerioProvider><Recovery />{routes}</PerioProvider>;
}
