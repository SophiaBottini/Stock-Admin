import React from 'react';
import ReactDOM from 'react-dom/client';
import Bot from './pages/Bot.jsx';
import Nomenclador from './pages/Nomenclador.jsx';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DemoStoreProvider } from './store.jsx';
import { AuthProvider, RequireClinic } from './auth.jsx';
import { RemoteStoreProvider } from './remoteStore.jsx';
import Layout from './components/Layout.jsx';
import Today from './pages/Today.jsx';
import Appointments from './pages/Appointments.jsx';
import Patients from './pages/Patients.jsx';
import PatientRecord from './pages/PatientRecord.jsx';
import { Billing, Labs, Pharmacy, Reports } from './pages/Admin.jsx';
import Team from './pages/Team.jsx';
import Reminders from './pages/Reminders.jsx';
import Landing from './pages/Landing.jsx';
import PerioApp from './pages/PerioApp.jsx';
import PerioCloud from './perio/PerioCloud.jsx';
import { isConfigured } from './lib/supabase.js';
import PlanGate from './components/PlanGate.jsx';
import PlatformAdmin from './pages/PlatformAdmin.jsx';
import { Forgot, Login, NewPassword, Onboarding, Signup } from './pages/Auth.jsx';
import './styles.css';

// Build para compartir la demo como página única (VITE_SHARE=1): rutas con # y la demo como inicio.
const SHARE = import.meta.env.VITE_SHARE === '1';
const SHARE_START = import.meta.env.VITE_SHARE_START || '/demo';
const Router = SHARE ? HashRouter : BrowserRouter;
// Portal de clientes (VITE_PORTAL=1): se publica bajo /portal/ en la web de la empresa y arranca en el ingreso
const PORTAL = import.meta.env.VITE_PORTAL === '1';
const BASENAME = SHARE ? undefined : import.meta.env.BASE_URL.replace(/\/$/, '') || undefined;
// Alivia Perio como sitio propio (VITE_APP=perio): la herramienta en la raíz y nada más
const PERIO_ONLY = import.meta.env.VITE_APP === 'perio';
// Con su proyecto de Supabase conectado tiene cuentas y suscripción; sin conectar, queda la versión sin cuenta

// Las pantallas son las mismas en la demo (datos de ejemplo en el navegador) y en la app real (servidor)
const screens = [
  <Route key="i" index element={<Today />} />,
  <Route key="t" path="turnos" element={<Appointments />} />,
  <Route key="p" path="pacientes" element={<Patients />} />,
  <Route key="h" path="pacientes/:id" element={<PatientRecord />} />,
  <Route key="w" path="recordatorios" element={<PlanGate feature="recordatorios"><Reminders /></PlanGate>} />,
  <Route key="l" path="laboratorio" element={<Labs />} />,
  <Route key="f" path="farmacia" element={<Pharmacy />} />,
  <Route key="b" path="facturacion" element={<Billing />} />,
  <Route key="r" path="reportes" element={<Reports />} />,
  <Route key="n" path="nomenclador" element={<PlanGate feature="nomenclador"><Nomenclador /></PlanGate>} />,
  <Route key="bot" path="bot" element={<PlanGate feature="bot"><Bot /></PlanGate>} />,
];

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthProvider>
      <Router basename={BASENAME}>
        {PERIO_ONLY ? (isConfigured ? <PerioCloud /> : <Routes><Route path="*" element={<PerioApp />} /></Routes>) : (
        <Routes>
          <Route path="/" element={SHARE ? <Navigate to={SHARE_START} replace /> : PORTAL ? <Navigate to="/app" replace /> : <Landing />} />
          <Route path="/presentacion" element={<Landing />} />
          <Route path="/perio" element={<PerioApp />} />
          <Route path="/demo" element={<DemoStoreProvider><Layout /></DemoStoreProvider>}>
            {screens}
            <Route path="*" element={<Today />} />
          </Route>
          <Route path="/odonto" element={<DemoStoreProvider variant="dental"><Layout /></DemoStoreProvider>}>
            {screens}
            <Route path="*" element={<Today />} />
          </Route>
          <Route path="/ingresar" element={<Login />} />
          <Route path="/registro" element={<Signup />} />
          <Route path="/recuperar" element={<Forgot />} />
          <Route path="/nueva-clave" element={<NewPassword />} />
          <Route path="/bienvenida" element={<Onboarding />} />
          <Route path="/admin" element={<PlatformAdmin />} />
          <Route path="/app" element={<RequireClinic><RemoteStoreProvider><Layout /></RemoteStoreProvider></RequireClinic>}>
            {screens}
            <Route path="equipo" element={<Team />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>
          <Route path="*" element={PORTAL ? <Navigate to="/app" replace /> : <Landing />} />
        </Routes>
        )}
      </Router>
    </AuthProvider>
  </React.StrictMode>,
);
