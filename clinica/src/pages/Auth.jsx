import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import Icon, { Logo } from '../components/Icon.jsx';
import { FullScreen, useAuth } from '../auth.jsx';
import { errorMessage, supabase } from '../lib/supabase.js';

const origin = () => window.location.origin + import.meta.env.BASE_URL.replace(/\/$/, '');

function AuthShell({ title, subtitle, children, foot }) {
  return (
    <div className="auth-screen">
      <div className="auth-card">
        <Link to="/" className="auth-brand"><Logo /> <span>Alivia</span></Link>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
        {children}
      </div>
      {foot && <p className="auth-foot">{foot}</p>}
    </div>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = (fn) => async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await fn(); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

const Err = ({ children }) => (children ? <p className="error" role="alert"><Icon name="alert" size={14} /> {children}</p> : null);

export function NotConfigured() {
  return (
    <AuthShell title="Falta conectar el servidor" subtitle="Esta copia de Alivia todavía no tiene la base de datos configurada.">
      <p className="small">Cargá <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_ANON_KEY</code> (ver <code>README.md</code>) y volvé a publicar.</p>
      <Link to="/demo" className="btn btn-primary btn-block">Ver la demo mientras tanto</Link>
    </AuthShell>
  );
}

export function Login() {
  const { configured, session, membership, loading, load } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit();
  const back = params.get('volver')?.startsWith('/app') ? params.get('volver') : '/app';
  const toAdmin = params.get('volver') === '/admin'; // el panel de Cardo no necesita clínica

  if (!configured) return <NotConfigured />;
  if (loading && !busy) return <FullScreen><div className="spinner" aria-label="Cargando" /></FullScreen>;
  if (session && !busy) return <Navigate to={toAdmin ? '/admin' : membership ? back : '/bienvenida'} replace />;

  const submit = run(async () => {
    const { data, error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (e) throw e;
    const m = await load(data.session);
    if (data.user?.user_metadata?.must_change_password) return nav('/nueva-clave', { replace: true });
    nav(toAdmin ? '/admin' : m ? back : '/bienvenida', { replace: true });
  });

  return (
    <AuthShell title="Ingresar" subtitle="Entrá con el mail y la contraseña de tu usuario."
      foot={import.meta.env.VITE_SIGNUP === '0'
        ? <>¿No tenés usuario? Pedíselo a quien administra el equipo de tu consultorio.</>
        : <>¿Tu consultorio todavía no usa Alivia? <Link to="/registro" className="link">Creá el espacio de tu consultorio</Link><br /><span className="muted">¿Trabajás en uno que ya lo usa? Pedile tu usuario a quien lo administra.</span></>}>
      <form className="form" onSubmit={submit}>
        <label>Mail<input type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Contraseña<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <Err>{error}</Err>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        <Link to="/recuperar" className="link small center-text">Olvidé mi contraseña</Link>
      </form>
    </AuthShell>
  );
}

export function Signup() {
  const { configured, session, load } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  if (!configured) return <NotConfigured />;
  if (session && !busy) return <Navigate to="/bienvenida" replace />;
  if (sent) {
    return (
      <AuthShell title="Revisá tu mail" subtitle={`Te mandamos un enlace a ${f.email} para confirmar la cuenta.`}>
        <p className="small muted">Abrilo desde esta misma computadora. Si no llega en unos minutos, mirá en correo no deseado.</p>
        <Link to="/ingresar" className="btn btn-block">Volver a ingresar</Link>
      </AuthShell>
    );
  }

  const submit = run(async () => {
    if (f.password.length < 8) throw new Error('La contraseña tiene que tener al menos 8 caracteres.');
    const { data, error: e } = await supabase.auth.signUp({
      email: f.email.trim(), password: f.password,
      options: { data: { full_name: f.name.trim() }, emailRedirectTo: `${origin()}/bienvenida` },
    });
    if (e) throw e;
    if (!data.session) { setSent(true); return; }
    const m = await load(data.session);
    nav(m ? '/app' : '/bienvenida', { replace: true });
  });

  return (
    <AuthShell title="Creá el espacio de tu consultorio" subtitle="Vas a ser quien lo administra: después creás los usuarios de tu equipo desde «Equipo»."
      foot={<>¿Ya tenés usuario? <Link to="/ingresar" className="link">Ingresá</Link></>}>
      <form className="form" onSubmit={submit}>
        <label>Nombre y apellido<input required autoComplete="name" autoFocus value={f.name} onChange={set('name')} placeholder="Dra. Sofía Benítez" /></label>
        <label>Mail<input type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></label>
        <label>Contraseña<input type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} placeholder="Al menos 8 caracteres" /></label>
        <Err>{error}</Err>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Creando…' : 'Crear cuenta'}</button>
      </form>
    </AuthShell>
  );
}

export function Forgot() {
  const { configured } = useAuth();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();
  if (!configured) return <NotConfigured />;
  const submit = run(async () => {
    const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${origin()}/nueva-clave` });
    if (e) throw e;
    setSent(true);
  });
  return (
    <AuthShell title="Recuperar contraseña" subtitle={sent ? `Si ${email} tiene usuario, le llega un enlace para elegir una contraseña nueva.` : 'Te mandamos un enlace para elegir una contraseña nueva.'}
      foot={<Link to="/ingresar" className="link">Volver a ingresar</Link>}>
      {!sent && (
        <form className="form" onSubmit={submit}>
          <label>Mail<input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <Err>{error}</Err>
          <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Enviando…' : 'Enviar enlace'}</button>
        </form>
      )}
    </AuthShell>
  );
}

export function NewPassword() {
  const { configured, session, loading, setRecovering, mustChange, load } = useAuth();
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit();
  if (!configured) return <NotConfigured />;
  if (loading) return <FullScreen><div className="spinner" aria-label="Cargando" /></FullScreen>;
  if (!session) {
    return (
      <AuthShell title="El enlace venció" subtitle="Pedí uno nuevo para cambiar la contraseña.">
        <Link to="/recuperar" className="btn btn-primary btn-block">Pedir otro enlace</Link>
      </AuthShell>
    );
  }
  const submit = run(async () => {
    if (password.length < 8) throw new Error('La contraseña tiene que tener al menos 8 caracteres.');
    const { data, error: e } = await supabase.auth.updateUser({ password, data: { must_change_password: false } });
    if (e) throw e;
    setRecovering(false);
    const { data: s } = await supabase.auth.getSession();
    await load(s.session || { ...session, user: data.user });
    nav('/app', { replace: true });
  });
  return (
    <AuthShell title={mustChange ? 'Elegí tu contraseña' : 'Nueva contraseña'} subtitle={mustChange ? 'Es tu primer ingreso: cambiá la contraseña que te dieron por una que sepas solo vos.' : undefined}>
      <form className="form" onSubmit={submit}>
        <label>Contraseña nueva<input type="password" required minLength={8} autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <Err>{error}</Err>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
      </form>
    </AuthShell>
  );
}

// Primer ingreso: quien se registra sin invitación da de alta su clínica
export function Onboarding() {
  const { configured, session, membership, loading, user, refreshMembership, signOut } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ clinic: '', city: '', name: user?.user_metadata?.full_name || '', pro: true, specialty: '', room: 'Consultorio 1', kind: 'odontologia' });
  const { busy, error, run } = useSubmit();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  if (!configured) return <NotConfigured />;
  if (loading && !busy) return <FullScreen><div className="spinner" aria-label="Cargando" /></FullScreen>;
  if (!session) return <Navigate to="/ingresar" replace />;
  if (membership && !busy) return <Navigate to="/app" replace />;

  const submit = run(async () => {
    const { data: cid, error: e } = await supabase.rpc('create_clinic', {
      clinic_name: f.clinic, city: f.city, full_name: f.name, is_professional: f.pro, specialty: f.specialty, room: f.room,
    });
    if (e) throw e;
    if (f.kind !== 'medicina') { const r = await supabase.from('clinics').update({ specialty: f.kind }).eq('id', cid); if (r.error) throw r.error; }
    await refreshMembership();
    nav('/app', { replace: true });
  });

  return (
    <AuthShell title="Tu clínica" subtitle="Cargá los datos básicos. Después sumás al resto del equipo desde «Equipo»."
      foot={<>¿Trabajás en un consultorio que ya usa Alivia? Pedile tu usuario a quien lo administra. · <button className="link" onClick={signOut}>Salir</button></>}>
      <form className="form" onSubmit={submit}>
        <label>Nombre de la clínica<input required autoFocus value={f.clinic} onChange={set('clinic')} placeholder="Centro Médico Palermo" /></label>
        <label>Ciudad<input value={f.city} onChange={set('city')} placeholder="CABA" /></label>
        <label>Tipo de consultorio
          <select className="select" value={f.kind} onChange={set('kind')}>
            <option value="odontologia">Odontología (odontograma, plan de tratamiento, nomenclador)</option>
            <option value="medicina">Clínica médica</option>
          </select>
        </label>
        <label>Tu nombre<input required value={f.name} onChange={set('name')} placeholder="Dra. Sofía Benítez" /></label>
        <label className="check"><input type="checkbox" checked={f.pro} onChange={set('pro')} /> Yo también atiendo pacientes</label>
        {f.pro && (
          <div className="form-grid">
            <label>Especialidad<input value={f.specialty} onChange={set('specialty')} placeholder="Clínica médica" /></label>
            <label>Consultorio<input value={f.room} onChange={set('room')} /></label>
          </div>
        )}
        <Err>{error}</Err>
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Creando…' : 'Crear clínica'}</button>
      </form>
    </AuthShell>
  );
}
