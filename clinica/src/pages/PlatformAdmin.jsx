import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import Icon, { Logo } from '../components/Icon.jsx';
import { useAuth } from '../auth.jsx';
import { errorMessage, supabase } from '../lib/supabase.js';
import { PLAN_LABEL, planStatus } from '../lib/plans.js';
import { tempPassword } from './Team.jsx';

// Panel de Cardo: clientes, planes y altas. Solo para usuarios de la tabla platform_admins.
const PLANS = ['prueba', 'esencial', 'profesional', 'premium'];
const isoDay = (d) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
const addDays = (base, n) => { const d = new Date(Math.max(Date.parse(base) || 0, Date.now())); d.setDate(d.getDate() + n); return isoDay(d); };
const endOfDay = (day) => new Date(`${day}T23:59:59-03:00`).toISOString();
const fmt = (d) => new Date(d).toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });

async function altaCliente(body) {
  const { data, error } = await supabase.functions.invoke('alta-cliente', { body });
  if (error) {
    let msg = '';
    try { msg = (await error.context.json()).error; } catch { /* sin detalle */ }
    throw new Error(msg || 'No se pudo completar. Revisá que la función «alta-cliente» esté instalada en Supabase.');
  }
  return data;
}

function Row({ c, onSaved }) {
  const [plan, setPlan] = useState(c.plan);
  const [until, setUntil] = useState(isoDay(c.active_until));
  const [note, setNote] = useState(c.plan_note || '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const st = planStatus(c.plan, c.active_until);
  const dirty = plan !== c.plan || until !== isoDay(c.active_until) || note !== (c.plan_note || '');
  const save = async (p = plan, u = until) => {
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('admin_set_plan', { c: c.id, new_plan: p, until: endOfDay(u), note });
    setBusy(false);
    if (error) setErr(errorMessage(error)); else onSaved();
  };
  return (
    <tr className={!st.active ? 'pa-off' : ''}>
      <td><strong>{c.name}</strong><small className="muted">{[c.city, c.specialty === 'odontologia' ? 'Odontología' : 'Medicina'].filter(Boolean).join(' · ')}</small><small className="muted">{c.owner_email || 'sin administrador'}</small></td>
      <td className="num">{c.members}</td>
      <td className="num">{c.patients}</td>
      <td>
        <select value={plan} onChange={(e) => setPlan(e.target.value)} aria-label={`Plan de ${c.name}`}>
          {PLANS.map((p) => <option key={p} value={p}>{PLAN_LABEL[p]}</option>)}
        </select>
      </td>
      <td>
        <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} aria-label={`Activa hasta (${c.name})`} />
        <small className={st.active ? 'muted' : 'pa-red'}>{st.active ? `${st.daysLeft} días` : 'Vencida'}</small>
      </td>
      <td><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (pago, acuerdo…)" aria-label={`Nota de ${c.name}`} /></td>
      <td className="pa-actions">
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => save(plan, addDays(c.active_until, 14))}>+14 días</button>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => save(plan, addDays(c.active_until, 30))}>+1 mes</button>
        <button type="button" className="btn btn-sm btn-primary" disabled={busy || !dirty} onClick={() => save()}>Guardar</button>
        {err && <small className="pa-red">{err}</small>}
      </td>
    </tr>
  );
}

function NewClient({ onCreated }) {
  const empty = { email: '', full_name: '', clinic_name: '', city: '', specialty: 'odontologia', is_professional: true, plan: 'prueba', until: addDays(null, 14) };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((x) => ({ ...x, [k]: v, ...(k === 'plan' ? { until: addDays(null, v === 'prueba' ? 14 : 30) } : {}) }));
  };
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    const password = tempPassword();
    try {
      await altaCliente({ ...f, password });
      setDone({ ...f, password }); setF(empty); onCreated();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  if (done) {
    const app = window.location.origin + (import.meta.env.BASE_URL || '/');
    const msg = `¡Hola ${done.full_name}! Ya está listo Alivia para ${done.clinic_name}.\n\nEntrá en ${app}ingresar\nUsuario: ${done.email}\nContraseña inicial: ${done.password}\n\nLa primera vez te pide elegir una contraseña nueva. Después, desde «Equipo», creás el usuario de cada profesional y de recepción.`;
    return (
      <div className="card pa-done">
        <h3><Icon name="check" /> Cliente creado: {done.clinic_name}</h3>
        <p className="muted">Plan {PLAN_LABEL[done.plan]} hasta el {fmt(endOfDay(done.until))}. Mandale estos datos (la contraseña no se vuelve a mostrar):</p>
        <pre className="pa-msg">{msg}</pre>
        <div className="pa-actions">
          <button type="button" className="btn btn-primary" onClick={() => navigator.clipboard?.writeText(msg)}>Copiar mensaje</button>
          <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer">Mandar por WhatsApp</a>
          <button type="button" className="btn" onClick={() => setDone(null)}>Dar de alta otro</button>
        </div>
      </div>
    );
  }
  return (
    <form className="card pa-form" onSubmit={submit}>
      <h3>Alta de cliente</h3>
      <div className="pa-grid">
        <label>Consultorio<input required minLength={2} value={f.clinic_name} onChange={set('clinic_name')} placeholder="Odontología …" /></label>
        <label>Ciudad<input value={f.city} onChange={set('city')} placeholder="San Isidro" /></label>
        <label>Rubro<select value={f.specialty} onChange={set('specialty')}><option value="odontologia">Odontología</option><option value="medicina">Clínica médica</option></select></label>
        <label>Quién administra<input required minLength={2} value={f.full_name} onChange={set('full_name')} placeholder="Nombre y apellido" /></label>
        <label>Su mail (usuario)<input required type="email" value={f.email} onChange={set('email')} placeholder="nombre@consultorio.com" /></label>
        <label className="pa-check"><input type="checkbox" checked={f.is_professional} onChange={set('is_professional')} /> Atiende pacientes (es profesional)</label>
        <label>Plan<select value={f.plan} onChange={set('plan')}>{PLANS.map((p) => <option key={p} value={p}>{PLAN_LABEL[p]}{p === 'premium' ? ' (full servicios)' : ''}</option>)}</select></label>
        <label>Activo hasta<input required type="date" value={f.until} min={isoDay(Date.now())} onChange={set('until')} /></label>
      </div>
      {err && <p className="form-error">{err}</p>}
      <button className="btn btn-primary" disabled={busy}>{busy ? 'Creando…' : 'Crear cliente y usuario'}</button>
      <p className="muted small">Se crea con una contraseña inicial que el sistema le pide cambiar en el primer ingreso.</p>
    </form>
  );
}

export default function PlatformAdmin() {
  const { configured, session, loading, signOut } = useAuth();
  const [allowed, setAllowed] = useState(null);
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_clinics');
    if (error) setErr(errorMessage(error)); else { setRows(data || []); setErr(''); }
  }, []);
  useEffect(() => {
    if (!session) return;
    supabase.rpc('is_platform_admin').then(({ data }) => { setAllowed(!!data); if (data) load(); });
  }, [session, load]);
  const stats = useMemo(() => {
    const s = rows.map((r) => planStatus(r.plan, r.active_until));
    return {
      total: rows.length,
      trial: s.filter((x) => x.active && x.plan === 'prueba').length,
      paying: s.filter((x) => x.active && x.plan !== 'prueba').length,
      off: s.filter((x) => !x.active).length,
    };
  }, [rows]);
  const shown = rows.filter((r) => !q || `${r.name} ${r.city} ${r.owner_email}`.toLowerCase().includes(q.toLowerCase()));

  if (!configured) return <Navigate to="/ingresar" replace />;
  if (loading) return null;
  if (!session) return <Navigate to="/ingresar?volver=/admin" replace />;
  if (allowed === false) {
    return <div className="pa"><div className="card pa-done"><h3>Sin acceso</h3><p className="muted">Este panel es solo para el equipo de Cardo.</p></div></div>;
  }
  return (
    <div className="pa">
      <header className="pa-head">
        <span className="brand"><Logo /> <span>Alivia · Panel de Cardo</span></span>
        <button type="button" className="btn btn-sm" onClick={signOut}>Salir</button>
      </header>
      <div className="pa-stats">
        <div className="card"><small>Clientes</small><strong>{stats.total}</strong></div>
        <div className="card"><small>En prueba</small><strong>{stats.trial}</strong></div>
        <div className="card"><small>Con plan activo</small><strong>{stats.paying}</strong></div>
        <div className="card"><small>Vencidos</small><strong>{stats.off}</strong></div>
      </div>
      <NewClient onCreated={load} />
      <section className="card pa-list">
        <div className="pa-list-head">
          <h3>Clientes</h3>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, ciudad o mail" aria-label="Buscar clientes" />
        </div>
        {err && <p className="form-error">{err}</p>}
        <div className="pa-table">
          <table>
            <thead><tr><th>Consultorio</th><th>Usuarios</th><th>Pacientes</th><th>Plan</th><th>Activo hasta</th><th>Nota</th><th /></tr></thead>
            <tbody>{shown.map((c) => <Row key={`${c.id}-${c.plan}-${c.active_until}`} c={c} onSaved={load} />)}</tbody>
          </table>
          {!shown.length && <p className="muted">Todavía no hay clientes.</p>}
        </div>
      </section>
    </div>
  );
}
