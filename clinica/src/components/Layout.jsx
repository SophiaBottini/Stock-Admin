import { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import Icon, { Logo } from './Icon.jsx';
import { useAuth } from '../auth.jsx';
import { DEMO_ROLES, ageOf, nowTime, todayLabel, useStore } from '../store.jsx';
import AppointmentModal from './AppointmentModal.jsx';
import { FEATURE_PLAN, PLAN_LABEL, hasFeature } from '../lib/plans.js';
import { CONTACT } from '../config.js';

// show: qué roles ven cada sección ('all', 'clinical', 'admin', 'billing')
const NAV = [
  { section: 'Clínica', items: [
    { to: '', icon: 'grid', label: 'Hoy', end: true },
    { to: '/turnos', icon: 'calendar', label: 'Turnos' },
    { to: '/pacientes', icon: 'record', label: 'Pacientes' },
    { to: '/recordatorios', icon: 'chat', label: 'Recordatorios', feature: 'recordatorios' },
    { to: '/bot', icon: 'bot', label: 'Bot de WhatsApp', feature: 'bot' },
    { to: '/laboratorio', icon: 'flask', label: 'Laboratorio', badge: 'labs', show: 'clinical', medicalOnly: true },
    { to: '/farmacia', icon: 'pill', label: 'Farmacia', show: 'clinical', medicalOnly: true },
  ] },
  { section: 'Administración', items: [
    { to: '/facturacion', icon: 'receipt', label: 'Facturación', show: 'billing' },
    { to: '/nomenclador', icon: 'file', label: 'Nomenclador', show: 'billing', dentalOnly: true, feature: 'nomenclador' },
    { to: '/reportes', icon: 'chart', label: 'Reportes' },
    { to: '/equipo', icon: 'usercheck', label: 'Equipo', show: 'admin' },
  ] },
];

// Aviso del plan: días de prueba, vencimiento cercano o suscripción vencida
function PlanBanner({ clinic }) {
  const st = clinic.planStatus;
  if (!st?.limited) return null;
  const soon = st.active && st.plan !== 'prueba' && st.daysLeft <= 7;
  if (st.active && st.plan !== 'prueba' && !soon) return null;
  const text = !st.active ? `Hola! Quiero renovar Alivia para ${clinic.name}.` : `Hola! Quiero elegir un plan de Alivia para ${clinic.name}.`;
  const wa = CONTACT.whatsapp ? `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(text)}` : null;
  const days = st.daysLeft === 1 ? '1 día' : `${st.daysLeft} días`;
  return (
    <div className={`plan-banner ${!st.active ? 'plan-banner-off' : ''}`} role="status">
      <Icon name={st.active ? 'clock' : 'lock'} size={16} />
      <span>{!st.active
        ? <><strong>La suscripción venció.</strong> Tus datos están guardados y los podés ver, pero no cargar ni cambiar nada.</>
        : st.plan === 'prueba'
          ? <><strong>Prueba gratis:</strong> te {st.daysLeft === 1 ? 'queda' : 'quedan'} {days} con todas las funciones.</>
          : <><strong>Tu plan {st.label} vence en {days}.</strong></>}</span>
      {wa && <a className="btn btn-sm" href={wa} target="_blank" rel="noreferrer">{st.active ? 'Elegir mi plan' : 'Renovar'}</a>}
    </div>
  );
}

export const Avatar = ({ text, color = 'peach', size = 'md' }) => <span className={`avatar avatar-${color} avatar-${size}`}>{text}</span>;

function Search() {
  const { state, base } = useStore();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const nav = useNavigate();

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return state.patients.filter((p) => [p.name, p.mrn, p.phone].some((f) => f.toLowerCase().includes(t))).slice(0, 6);
  }, [q, state.patients]);

  const go = (p) => { nav(`${base}/pacientes/${p.id}`); setQ(''); setOpen(false); ref.current?.blur(); };

  return (
    <div className="search">
      <Icon name="search" size={15} />
      <input ref={ref} value={q} placeholder="Buscar paciente, HC o teléfono"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) go(results[0]); if (e.key === 'Escape') ref.current.blur(); }} />
      <kbd>⌘K</kbd>
      {open && q && (
        <div className="search-results">
          {results.length === 0 && <div className="muted small pad">Sin resultados</div>}
          {results.map((p) => (
            <button key={p.id} onMouseDown={() => go(p)}>
              <strong>{p.name}</strong>
              <span className="muted small">{p.mrn} · {ageOf(p.birth).long} · {p.insurance}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { state, me, base, mode, can, error, clearError, role, setRole } = useStore();
  const dental = state.clinic.specialty === 'odontologia';
  const auth = useAuth();
  const [newAppt, setNewAppt] = useState(false);
  const [menu, setMenu] = useState(false);
  const pendingLabs = state.labs.filter((l) => l.status === 'Listo').length;

  return (
    <div className={`shell ${menu ? 'menu-open' : ''}`}>
      <aside className="sidebar" onClick={() => setMenu(false)}>
        <NavLink to={mode === 'demo' ? '/' : base} className="brand"><Logo /> <span>Alivia</span></NavLink>
        <button className="clinic-switch">
          <span className="clinic-icon"><Icon name="building" /></span>
          <span className="clinic-text"><strong>{state.clinic.name}</strong><small>{state.clinic.city || (mode === 'demo' ? 'Demo' : '')}</small></span>
          <Icon name="chevrons" size={14} />
        </button>

        {NAV.map((s) => {
          const items = s.items.filter((i) => (!i.show || can[i.show]) && !(dental && i.medicalOnly) && !(!dental && i.dentalOnly) && !(i.to === '/bot' && state.clinic.bookingBot === false));
          if (!items.length) return null;
          return (
          <nav key={s.section}>
            <div className="nav-label">{s.section}</div>
            {items.map((i) => (
              <NavLink key={i.to} to={base + i.to} end={i.end} className="nav-item">
                <Icon name={i.icon} /> <span>{i.label}</span>
                {i.badge === 'labs' && pendingLabs > 0 && <em className="badge">{pendingLabs}</em>}
                {i.feature && !hasFeature(state.clinic.planStatus, i.feature) && <em className="plan-lock" title={`Incluido desde el plan ${PLAN_LABEL[FEATURE_PLAN[i.feature]]}`}><Icon name="lock" size={12} /></em>}
              </NavLink>
            ))}
          </nav>
          );
        })}

        <div className="sidebar-spacer" />
        <div className="on-duty">
          <span className="small">De turno ahora</span>
          <div className="stack">{state.doctors.slice(0, 5).map((d) => <Avatar key={d.id} text={d.initials} color={d.color} />)}</div>
          <strong>{state.doctors.length} {state.doctors.length === 1 ? 'profesional' : 'profesionales'}{state.clinic.nurses ? ` · ${state.clinic.nurses} enfermeros` : ''}</strong>
          {state.clinic.closesAt && <span className="small">Abierto hasta {state.clinic.closesAt}</span>}
        </div>
        <div className="me">
          <Avatar text={me.initials} />
          <div><strong>{me.name}</strong><small>{me.subtitle}</small></div>
          {mode === 'app' && <button className="icon-btn sign-out" onClick={auth.signOut} aria-label="Cerrar sesión" title="Cerrar sesión"><Icon name="logout" /></button>}
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setMenu(true)} aria-label="Menú"><Icon name="menu" /></button>
          <Search />
          <div className="topbar-right">
            <span className="date"><Icon name="calendar" size={15} /> <strong>{todayLabel()}</strong> · {nowTime()}</span>
            {mode === 'demo' && setRole && (
              <div className="role-switch"><span>Ver como</span>
                <div className="seg">{Object.entries(DEMO_ROLES).map(([k, r]) => <button key={k} className={role === k ? 'active' : ''} onClick={() => setRole(k)}>{r.label}</button>)}</div>
              </div>
            )}
            {mode === 'demo' && <span className="demo-badge" title={state.clinic.preparedFor ? `Demo preparada para ${state.clinic.name} por Cardo Software. Pacientes y turnos ficticios.` : 'Datos de ejemplo'}>Demo{state.clinic.preparedFor && <span className="demo-extra"> · pacientes ficticios</span>}</span>}
            <button className="btn btn-primary" onClick={() => setNewAppt(true)}><Icon name="calendar" size={15} /> <span>Nuevo turno</span></button>
          </div>
        </header>
        <main className="content">
          <PlanBanner clinic={state.clinic} />
          {error && <div className="alert" role="alert"><Icon name="alert" size={16} /> <span>{error}</span><button className="link" onClick={clearError}>Cerrar</button></div>}
          <Outlet />
        </main>
      </div>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}
      {newAppt && <AppointmentModal onClose={() => setNewAppt(false)} />}
    </div>
  );
}
