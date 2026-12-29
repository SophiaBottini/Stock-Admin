import { useState } from 'react';
import Modal from './Modal.jsx';
import { coverageOf, insuranceLabel, needsToken } from '../data/coverage.js';
import { nowTime, useStore } from '../store.jsx';

// Registrar la llegada. Si la prepaga pide token, recepción lo carga acá antes de pasar a la sala de espera.
export function useArrival() {
  const { state, dispatch } = useStore();
  const [pending, setPending] = useState(null);
  const arrive = (a) => {
    const p = state.patients.find((x) => x.id === a.patientId);
    if (p && needsToken(p)) setPending(a);
    else dispatch({ type: 'CHECK_IN', id: a.id });
  };
  const modal = pending && <TokenModal appt={pending} onClose={() => setPending(null)} />;
  return [arrive, modal];
}

function TokenModal({ appt, onClose }) {
  const { state, dispatch } = useStore();
  const p = state.patients.find((x) => x.id === appt.patientId);
  const c = coverageOf(p);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const done = (auth) => { dispatch({ type: 'CHECK_IN', id: appt.id, auth }); onClose(); };
  const submit = (e) => {
    e.preventDefault();
    const t = token.replace(/\s/g, '');
    if (!/^[0-9A-Za-z]{3,10}$/.test(t)) return setError('El token tiene entre 3 y 10 caracteres, sin espacios.');
    done({ token: t, at: nowTime(), status: 'cargado' });
  };
  return (
    <Modal title={`Llegó ${p.name.split(' ')[0]} · token de ${c.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={() => done({ status: 'pendiente' })}>Lo pasa después</button><button className="btn btn-primary" form="token-form">Registrar llegada</button></>}>
      <form id="token-form" className="form" onSubmit={submit}>
        <dl className="facts compact">
          <dt>Cobertura</dt><dd>{insuranceLabel(c)}</dd>
          <dt>N.º de afiliado</dt><dd className="mono">{c.member || <span className="muted">sin cargar</span>}</dd>
        </dl>
        <label>Token de la atención
          <input className="token-input" inputMode="numeric" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Ej.: 482913" autoFocus />
        </label>
        <p className="muted small">El paciente lo genera en la app de {c.name} en el momento (dura unos minutos). Queda guardado en el turno para la liquidación a la prepaga.</p>
        {error && <p className="error">{error}</p>}
      </form>
    </Modal>
  );
}
