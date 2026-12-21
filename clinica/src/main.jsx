import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './store.jsx';
import Layout from './components/Layout.jsx';
import Today from './pages/Today.jsx';
import Appointments from './pages/Appointments.jsx';
import Patients from './pages/Patients.jsx';
import PatientRecord from './pages/PatientRecord.jsx';
import { Billing, Labs, Pharmacy, Reports } from './pages/Admin.jsx';
import Landing from './pages/Landing.jsx';
import './styles.css';

// Build para compartir la demo como página única (VITE_SHARE=1): rutas con # y la demo como inicio.
const SHARE = import.meta.env.VITE_SHARE === '1';
const Router = SHARE ? HashRouter : BrowserRouter;

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <StoreProvider>
      <Router>
        <Routes>
          <Route path="/" element={SHARE ? <Navigate to="/demo" replace /> : <Landing />} />
          <Route path="/presentacion" element={<Landing />} />
          <Route path="/demo" element={<Layout />}>
            <Route index element={<Today />} />
            <Route path="turnos" element={<Appointments />} />
            <Route path="pacientes" element={<Patients />} />
            <Route path="pacientes/:id" element={<PatientRecord />} />
            <Route path="laboratorio" element={<Labs />} />
            <Route path="farmacia" element={<Pharmacy />} />
            <Route path="facturacion" element={<Billing />} />
            <Route path="reportes" element={<Reports />} />
            <Route path="*" element={<Today />} />
          </Route>
          <Route path="*" element={<Landing />} />
        </Routes>
      </Router>
    </StoreProvider>
  </React.StrictMode>,
);
