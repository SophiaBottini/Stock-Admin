import Modal from './Modal.jsx';
import { useArrival } from './ArrivalModal.jsx';
import { needsToken } from '../data/coverage.js';
import { toMin, useStore } from '../store.jsx';

export default function CheckInModal({ onClose }) {
  const { state, doctorById } = useStore();
  const [arrive, tokenModal] = useArrival();
  const pending = state.appointments
    .filter((a) => a.status === 'booked' && a.mode === 'presencial')
    .sort((x, y) => toMin(x.start) - toMin(y.start));
  const patient = (id) => state.patients.find((p) => p.id === id);
  if (tokenModal) return tokenModal;

  return (
    <Modal title="Registrar llegada" onClose={onClose}>
      <p className="muted small">Al registrar la llegada, el paciente recibe un número y entra en la sala de espera del profesional. Si su prepaga pide token, se carga en el momento.</p>
      <ul className="pick-list">
        {pending.length === 0 && <li className="muted">No quedan turnos presenciales por recibir.</li>}
        {pending.map((a) => {
          const p = patient(a.patientId);
          const d = doctorById(a.doctorId);
          if (!p) return null;
          return (
            <li key={a.id}>
              <div><strong>{a.start} · {p.name}</strong><small>{d?.name} · {a.reason} · {p.insurance}{needsToken(p) ? ' · pide token' : ''}</small></div>
              <button className="btn btn-primary btn-sm" onClick={() => arrive(a)}>Llegó</button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
