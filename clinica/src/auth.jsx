import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { isConfigured, supabase } from './lib/supabase.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [membership, setMembership] = useState(null);
  const [loading, setLoading] = useState(isConfigured);
  const [recovering, setRecovering] = useState(false);
  const loadedFor = useRef(undefined); // id del usuario cuya clínica ya se cargó

  // Carga la clínica del usuario de esta sesión (y acepta invitaciones pendientes)
  const load = useCallback(async (s) => {
    setSession(s);
    const uid = s?.user?.id || null;
    if (!uid) { loadedFor.current = null; setMembership(null); setLoading(false); return null; }
    setLoading(true);
    try {
      await supabase.rpc('accept_invites');
      const { data, error } = await supabase
        .from('members').select('*, clinics(*)').eq('user_id', uid).order('created_at').limit(1);
      if (error) throw error;
      const m = data?.[0] || null;
      loadedFor.current = uid;
      setMembership(m);
      return m;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isConfigured) return undefined;
    let alive = true;
    supabase.auth.getSession().then(({ data }) => { if (alive) load(data.session).catch(() => setLoading(false)); });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      // Las llamadas a Supabase no deben esperar dentro de este aviso: se difieren
      setTimeout(() => {
        if (!alive) return;
        if ((s?.user?.id || null) !== loadedFor.current && loadedFor.current !== undefined) load(s).catch(() => setLoading(false));
        else setSession(s);
      }, 0);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [load]);

  const value = {
    configured: isConfigured,
    session,
    user: session?.user || null,
    mustChange: !!session?.user?.user_metadata?.must_change_password,
    membership,
    loading,
    recovering,
    setRecovering,
    load,
    refreshMembership: () => load(session),
    signOut: async () => { await supabase.auth.signOut(); loadedFor.current = null; setSession(null); setMembership(null); },
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function FullScreen({ children }) {
  return <div className="auth-screen"><div className="auth-card auth-center">{children}</div></div>;
}

// Protege /app: pide sesión y pertenecer a una clínica
export function RequireClinic({ children }) {
  const { configured, session, membership, loading, mustChange } = useAuth();
  const loc = useLocation();
  if (!configured) return <Navigate to="/ingresar" replace />;
  if (loading) return <FullScreen><div className="spinner" aria-label="Cargando" /></FullScreen>;
  if (!session) return <Navigate to={`/ingresar?volver=${encodeURIComponent(loc.pathname)}`} replace />;
  if (mustChange) return <Navigate to="/nueva-clave" replace />;
  if (!membership) return <Navigate to="/bienvenida" replace />;
  return children;
}
