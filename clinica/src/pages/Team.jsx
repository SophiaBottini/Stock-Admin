import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Avatar } from '../components/Layout.jsx';
import { useAuth } from '../auth.jsx';
import { errorMessage, supabase } from '../lib/supabase.js';
import { initials, useStore } from '../store.jsx';

const ROLES = { medico: 'Profesional', recepcion: 'Recepción', administracion: 'Administración' };
const COLORS = ['blue', 'green', 'violet'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

// Contraseña inicial fácil de dictar (la persona la cambia en su primer ingreso)
const WORDS = ['sol', 'mar', 'pino', 'luna', 'rio', 'nube', 'cielo', 'roca', 'hoja', 'flor', 'lago', 'monte'];
export const tempPassword = () => {
  const r = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  return `${WORDS[r(WORDS.length)]}-${WORDS[r(WORDS.length)]}-${String(1000 + r(9000))}`;
};

// Llama a la función del servidor que crea usuarios y cambia contraseñas
async function usersFn(body) {
  const { data, error } = await supabase.functions.invoke('crear-usuario', { body });
  if (error) {
    let msg = '';
    try { msg = (await error.context.json()).error; } catch { /* sin detalle */ }
    throw new Error(msg || 'No se pudo completar. Revisá que la función «crear-usuario» esté instalada en Supabase.');
  }
  return data;
}

// Equipo: profesionales que atienden, usuarios con acceso e invitaciones. Solo administradores.
export default function Team() {
  const { can, base, reload } = useStore();
  const { membership, user } = useAuth();
  const clinicId = membership.clinic_id;
  const [data, setData] = useState({ pros: [], members: [], invites: [] });
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [pro, setPro] = useState({ name: '', specialty: '', room: '' });
  const [inv, setInv] = useState({ email: '', name: '', role: 'recepcion', professional: '', admin: false, password: tempPassword() });
  const [created, setCreated] = useState(null); // datos para pasarle a la persona: mail y contraseña inicial
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, m, i] = await Promise.all([
      supabase.from('professionals').select('*').eq('clinic_id', clinicId).order('created_at'),
      supabase.from('members').select('*').eq('clinic_id', clinicId).order('created_at'),
      supabase.from('invites').select('*').eq('clinic_id', clinicId).is('accepted_at', null).order('created_at'),
    ]);
    for (const r of [p, m, i]) if (r.error) throw r.error;
    setData({ pros: p.data, members: m.data, invites: i.data });
  }, [clinicId]);

  useEffect(() => { load().catch((e) => setError(errorMessage(e))); }, [load]);

  if (!can.admin) return <Navigate to={base} replace />;

  const act = (fn, msg) => async (e) => {
    e?.preventDefault?.();
    setBusy(true); setError(''); setOk('');
    try { await fn(); await load(); await reload(); if (msg) setOk(msg); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
  };
  const must = ({ error: e }) => { if (e) throw e; };

  const active = data.pros.filter((p) => p.active);
  const addPro = act(async () => {
    const used = new Set(data.pros.map((p) => p.prefix));
    must(await supabase.from('professionals').insert({
      clinic_id: clinicId, name: pro.name.trim(), specialty: pro.specialty.trim(), room: pro.room.trim(),
      color: COLORS[data.pros.length % COLORS.length], prefix: [...LETTERS].find((l) => !used.has(l)) || 'Z',
    }));
    setPro({ name: '', specialty: '', room: '' });
  }, 'Profesional agregado. Ya aparece en la agenda.');

  const toggleActive = (p) => act(async () => {
    must(await supabase.from('professionals').update({ active: !p.active }).eq('id', p.id));
  });

  const createUser = act(async () => {
    if (inv.role === 'medico' && !inv.professional) throw new Error('Elegí qué profesional de la agenda es esta persona.');
    const email = inv.email.trim().toLowerCase();
    const name = inv.name.trim() || (inv.role === 'medico' ? data.pros.find((p) => p.id === inv.professional)?.name : '') || '';
    if (!name) throw new Error('Falta el nombre.');
    await usersFn({ action: 'create', email, password: inv.password, full_name: name, role: inv.role, is_admin: inv.admin, professional_id: inv.role === 'medico' ? inv.professional : null });
    setCreated({ name, email, password: inv.password });
    setInv({ email: '', name: '', role: 'recepcion', professional: '', admin: false, password: tempPassword() });
  });

  const resetPassword = (m) => act(async () => {
    const password = tempPassword();
    if (!window.confirm(`¿Darle una contraseña nueva a ${m.full_name || 'este usuario'}? La actual deja de funcionar.`)) return;
    await usersFn({ action: 'reset', user_id: m.user_id, password });
    setCreated({ name: m.full_name, email: '', password, reset: true });
  });

  const loginUrl = `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}/ingresar`;
  const shareText = created && `Hola${created.name ? ' ' + created.name.split(' ')[0] : ''}! Ya tenés tu usuario de Alivia.\nEntrá en ${loginUrl}${created.email ? `\nMail: ${created.email}` : ''}\nContraseña inicial: ${created.password}\nAl entrar te va a pedir que elijas tu propia contraseña.`;

  const removeInvite = (i) => act(async () => { must(await supabase.from('invites').delete().eq('id', i.id)); });
  const removeMember = (m) => act(async () => {
    if (!window.confirm(`¿Quitarle el acceso a ${m.full_name || 'este usuario'}?`)) return;
    must(await supabase.from('members').delete().eq('clinic_id', clinicId).eq('user_id', m.user_id));
  });

  const proName = (id) => data.pros.find((p) => p.id === id)?.name;

  return (
    <>
      <div className="page-head"><div><h1>Equipo</h1><p className="muted">Quién atiende en la agenda y quién puede entrar al sistema</p></div></div>
      {error && <div className="alert" role="alert"><Icon name="alert" size={15} /> {error}</div>}
      {ok && <div className="alert alert-ok" role="status"><Icon name="check" size={15} /> {ok}</div>}

      <div className="two-col team-grid">
        <section className="card card-pad">
          <div className="card-head"><h3>Profesionales en la agenda</h3><span className="pill">{active.length}</span></div>
          <ul className="team-list">
            {data.pros.map((p) => (
              <li key={p.id} className={p.active ? '' : 'inactive'}>
                <Avatar text={initials(p.name)} color={p.color} size="sm" />
                <div><strong>{p.name}</strong><small>{[p.specialty, p.room, `turnos ${p.prefix}-001…`].filter(Boolean).join(' · ')}</small></div>
                <button className="btn btn-sm btn-ghost" disabled={busy} onClick={toggleActive(p)}>{p.active ? 'Pausar' : 'Reactivar'}</button>
              </li>
            ))}
          </ul>
          <form className="form team-form" onSubmit={addPro}>
            <div className="form-grid">
              <label>Nombre<input required value={pro.name} onChange={(e) => setPro({ ...pro, name: e.target.value })} placeholder="Dra. Paula Ríos" /></label>
              <label>Especialidad<input value={pro.specialty} onChange={(e) => setPro({ ...pro, specialty: e.target.value })} placeholder="Ortodoncia" /></label>
              <label>Consultorio<input value={pro.room} onChange={(e) => setPro({ ...pro, room: e.target.value })} placeholder="Consultorio 2" /></label>
            </div>
            <button className="btn" disabled={busy}><Icon name="plus" size={15} /> Agregar profesional</button>
          </form>
        </section>

        <section className="card card-pad">
          <div className="card-head"><h3>Usuarios con acceso</h3><span className="pill">{data.members.length}</span></div>
          <ul className="team-list">
            {data.members.map((m) => (
              <li key={m.user_id}>
                <Avatar text={initials(m.full_name || '?')} size="sm" />
                <div>
                  <strong>{m.full_name || 'Sin nombre'}{m.user_id === user.id && <span className="muted"> (vos)</span>}</strong>
                  <small>{ROLES[m.role]}{m.professional_id && proName(m.professional_id) ? ` · ${proName(m.professional_id)}` : ''}{m.is_admin ? ' · administra el equipo' : ''}</small>
                </div>
                {m.user_id !== user.id && <span className="row-actions"><button className="btn btn-sm btn-ghost" disabled={busy} onClick={resetPassword(m)} title="Darle una contraseña nueva">Contraseña</button><button className="btn btn-sm btn-ghost" disabled={busy} onClick={removeMember(m)}>Quitar</button></span>}
              </li>
            ))}
            {data.invites.map((i) => (
              <li key={i.id} className="inactive">
                <Avatar text={<Icon name="mail" size={14} />} size="sm" />
                <div><strong>{i.full_name || i.email}</strong><small>Invitación pendiente · {i.email} · {ROLES[i.role]}</small></div>
                <button className="btn btn-sm btn-ghost" disabled={busy} onClick={removeInvite(i)}>Cancelar</button>
              </li>
            ))}
          </ul>
          {created && (
            <div className="created-box" role="status">
              <strong>{created.reset ? `Contraseña nueva para ${created.name || 'el usuario'}` : `Usuario creado: ${created.name}`}</strong>
              <pre>{shareText}</pre>
              <div className="row-actions">
                <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(shareText)}><Icon name="copy" size={14} /> Copiar</button>
                <a className="btn btn-sm" href={`https://wa.me/?text=${encodeURIComponent(shareText)}`} target="_blank" rel="noreferrer">Mandar por WhatsApp</a>
                <button className="btn btn-sm btn-ghost" onClick={() => setCreated(null)}>Listo</button>
              </div>
              <p className="muted small">Esta contraseña no se vuelve a mostrar. Si se pierde, tocá «Contraseña» en su usuario y se genera otra.</p>
            </div>
          )}
          <form className="form team-form" onSubmit={createUser}>
            <h4 className="form-title">Crear usuario</h4>
            <div className="form-grid">
              <label>Nombre<input value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} placeholder="Laura Gómez" /></label>
              <label>Mail (es su usuario)<input type="email" required value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} placeholder="laura@consultorio.com" /></label>
              <label>Rol
                <select className="select" value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
                  {Object.entries(ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              {inv.role === 'medico' && (
                <label>Es el/la profesional
                  <select className="select" required value={inv.professional} onChange={(e) => setInv({ ...inv, professional: e.target.value })}>
                    <option value="">Elegí…</option>
                    {active.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              )}
              <label>Contraseña inicial<input required minLength={8} value={inv.password} onChange={(e) => setInv({ ...inv, password: e.target.value })} /></label>
            </div>
            <label className="check"><input type="checkbox" checked={inv.admin} onChange={(e) => setInv({ ...inv, admin: e.target.checked })} /> Puede administrar el equipo</label>
            <p className="muted small">Recepción y administración no ven historias clínicas, odontogramas, estudios ni recetas. Solo los profesionales. En su primer ingreso, cada persona cambia la contraseña por una propia.</p>
            <button className="btn btn-dark" disabled={busy}><Icon name="plus" size={15} /> Crear usuario</button>
          </form>
        </section>
      </div>
    </>
  );
}
