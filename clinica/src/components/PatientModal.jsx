import { useState } from 'react';
import Modal from './Modal.jsx';
import { COVERAGES, coverageByName, coverageOf, insuranceLabel } from '../data/coverage.js';
import { uid, useStore } from '../store.jsx';

const empty = { name: '', dni: '', birth: '', sex: 'F', phone: '', email: '', covName: 'Particular', plan: '', member: '' };

// Alta y edición de los datos administrativos del paciente (los ve y edita recepción)
export default function PatientModal({ patient, onClose, onSaved }) {
  const { state, dispatch } = useStore();
  const editing = !!patient;
  const [f, setF] = useState(() => {
    if (!patient) return empty;
    const c = coverageOf(patient);
    return { name: patient.name, dni: patient.dni || '', birth: patient.birth, sex: patient.sex, phone: patient.phone === '—' ? '' : patient.phone || '', email: patient.email || '', covName: c.name, plan: c.plan || '', member: c.member || '' };
  });
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const cov = coverageByName(f.covName);
  const particular = f.covName === 'Particular';

  const submit = (e) => {
    e.preventDefault();
    if (f.name.trim().length < 3) return setError('Escribí nombre y apellido.');
    if (!f.birth) return setError('Falta la fecha de nacimiento.');
    if (f.dni && !/^\d{7,8}$/.test(f.dni.replace(/\./g, ''))) return setError('El DNI tiene que tener 7 u 8 números.');
    if (!particular && !f.member.trim()) return setError(`Falta el número de afiliado de ${f.covName}. Está en la credencial.`);
    const coverage = particular ? { name: 'Particular', plan: '', member: '' } : { name: f.covName, plan: f.plan.trim(), member: f.member.trim() };
    const data = {
      name: f.name.trim(), dni: f.dni.replace(/\./g, ''), birth: f.birth, sex: f.sex, phone: f.phone.trim() || '—', email: f.email.trim(),
      coverage, insurance: insuranceLabel(coverage),
    };
    if (editing) {
      dispatch({ type: 'UPDATE_PATIENT', id: patient.id, data });
      onSaved?.(patient.id);
    } else {
      const id = uid();
      dispatch({ type: 'ADD_PATIENT', patient: {
        id, ...data, mrn: `HC-${String(state.patients.length + 1000).padStart(5, '0')}`,
        blood: null, conditions: [], allergies: [], meds: [], vitals: null, hba1c: [], labs: [], lastVisit: null, clinicalLoaded: true, teeth: {}, plan: [], studies: [],
      } });
      onSaved?.(id);
    }
    onClose();
  };

  return (
    <Modal title={editing ? 'Datos del paciente' : 'Nuevo paciente'} onClose={onClose} width={560}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" form="patient-form">{editing ? 'Guardar cambios' : 'Registrar paciente'}</button></>}>
      <form id="patient-form" className="form" onSubmit={submit}>
        <div className="form-grid">
          <label className="span-2">Nombre y apellido<input value={f.name} onChange={set('name')} autoFocus /></label>
          <label>DNI<input inputMode="numeric" value={f.dni} onChange={set('dni')} placeholder="30123456" /></label>
          <label>Fecha de nacimiento<input type="date" value={f.birth} max={new Date().toLocaleDateString('en-CA')} onChange={set('birth')} /></label>
          <label>Sexo<select value={f.sex} onChange={set('sex')}><option value="F">Femenino</option><option value="M">Masculino</option><option value="X">X / otro</option></select></label>
          <label>Celular (WhatsApp)<input type="tel" value={f.phone} onChange={set('phone')} placeholder="11 5555-0000" /></label>
          <label className="span-2">Mail<input type="email" value={f.email} onChange={set('email')} placeholder="opcional" /></label>
        </div>
        <fieldset className="fieldset">
          <legend>Cobertura</legend>
          <div className="form-grid">
            <label>Obra social o prepaga
              <select value={f.covName} onChange={(e) => setF({ ...f, covName: e.target.value, plan: '' })}>{COVERAGES.map((c) => <option key={c.name}>{c.name}</option>)}</select>
            </label>
            {!particular && (
              <label>Plan
                {cov?.plans ? (
                  <select value={f.plan} onChange={set('plan')}><option value="">Elegir…</option>{cov.plans.map((p) => <option key={p}>{p}</option>)}</select>
                ) : <input value={f.plan} onChange={set('plan')} placeholder="Ej.: plan general" />}
              </label>
            )}
            {!particular && <label className="span-2">Número de afiliado<input value={f.member} onChange={set('member')} placeholder="Como figura en la credencial" /></label>}
          </div>
          {cov?.token && <p className="muted small">{f.covName} pide un <strong>token</strong> en cada atención: el paciente lo genera en la app de su prepaga y se carga al registrar la llegada.</p>}
        </fieldset>
        {error && <p className="error">{error}</p>}
      </form>
    </Modal>
  );
}
