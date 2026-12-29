import { useMemo, useRef, useState } from 'react';
import Modal from './Modal.jsx';
import Icon from './Icon.jsx';
import { TEMPLATES, checkAppointments, checkPatients, parseTable } from '../lib/importer.js';
import { downloadCsv } from '../pages/Nomenclador.jsx';
import { todayISO, uid, useStore } from '../store.jsx';

const CHIP = { ok: ['chip-green', 'Lista'], warn: ['chip-amber', 'Con aviso'], error: ['chip-red', 'Error'], dup: ['chip-gray', 'Se omite'] };
const blankClinical = { blood: null, conditions: [], allergies: [], meds: [], vitals: null, hba1c: [], labs: [], lastVisit: null, clinicalLoaded: true, teeth: {}, plan: [], studies: [] };

// Importar pacientes y turnos desde Excel o CSV. Lo puede hacer el propio consultorio, sin ayuda.
export default function ImportModal({ initial = 'patients', onClose }) {
  const { state, dispatch } = useStore();
  const [kind, setKind] = useState(initial);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [done, setDone] = useState(null);
  const [filter, setFilter] = useState('all');
  const fileRef = useRef(null);

  const rows = useMemo(() => parseTable(text), [text]);
  const today = todayISO();
  const result = useMemo(() => {
    if (!rows.length) return null;
    if (kind === 'patients') return checkPatients(rows, state.patients);
    const appts = [...state.appointments.map((a) => ({ ...a, day: a.day || today })), ...(state.upcoming || [])];
    return checkAppointments(rows, { doctors: state.doctors, patients: state.patients, appointments: appts, today });
  }, [rows, kind, state.patients, state.doctors, state.appointments, state.upcoming, today]);

  const items = result?.items || [];
  const count = (s) => items.filter((i) => i.status === s).length;
  const importable = items.filter((i) => i.status === 'ok' || i.status === 'warn');
  const shown = filter === 'all' ? items : items.filter((i) => i.status === filter);

  const readFile = (f) => {
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) { setFileName(''); setText(''); alert('Abrí el Excel, seleccioná la tabla (Ctrl+A), copiala (Ctrl+C) y pegala en el recuadro. También podés guardarlo como CSV y subirlo.'); return; }
    setFileName(f.name);
    const r = new FileReader();
    r.onload = () => {
      let t = String(r.result || '');
      if (t.includes('\ufffd')) { const r2 = new FileReader(); r2.onload = () => setText(String(r2.result || '')); r2.readAsText(f, 'windows-1252'); return; }
      setText(t);
    };
    r.readAsText(f, 'utf-8');
  };

  const run = () => {
    const mrnStart = state.patients.length + 1000;
    if (kind === 'patients') {
      const patients = importable.map((i, n) => ({ id: uid(), ...i.patient, phone: i.patient.phone || '—', mrn: `HC-${String(mrnStart + n + 1).padStart(5, '0')}`, ...blankClinical }));
      dispatch({ type: 'IMPORT_PATIENTS', patients });
      setDone({ patients: patients.length, appts: 0 });
      return;
    }
    const idFor = new Map();
    const patients = [];
    importable.forEach((i) => {
      if (!i.patient._new || idFor.has(i.patient)) return;
      const id = uid();
      idFor.set(i.patient, id);
      const { _new, ...p } = i.patient;
      patients.push({ id, ...p, phone: p.phone || '—', mrn: `HC-${String(mrnStart + patients.length + 1).padStart(5, '0')}`, ...blankClinical });
    });
    const appts = importable.map((i) => ({
      id: uid(), ...i.appt, patientId: i.patient._new ? idFor.get(i.patient) : i.patient.id,
      status: 'booked', mode: 'presencial', checkIn: null, ticket: null, source: 'import',
    }));
    dispatch({ type: 'IMPORT_APPOINTMENTS', patients, appts });
    setDone({ patients: patients.length, appts: appts.length });
  };

  const switchKind = (k) => { setKind(k); setText(''); setFileName(''); setDone(null); setFilter('all'); };
  const template = () => downloadCsv(kind === 'patients' ? 'plantilla-pacientes.csv' : 'plantilla-turnos.csv',
    kind === 'patients' ? TEMPLATES.patients : [TEMPLATES.appointments[0], ...TEMPLATES.appointments.slice(1).map((r, i) => { const x = [...r]; x[3] = state.doctors[i % state.doctors.length]?.name || x[3]; return x; })]);

  if (done) {
    return (
      <Modal title="Importación terminada" onClose={onClose} width={480} footer={<button className="btn btn-primary" onClick={onClose}>Listo</button>}>
        <div className="import-done">
          <span className="stat-icon tone-green"><Icon name="check" size={18} /></span>
          <p><b>{done.appts ? `${done.appts} turnos importados` : `${done.patients} pacientes importados`}</b>{done.appts && done.patients ? ` y ${done.patients} pacientes nuevos registrados` : ''}.</p>
          <p className="muted small">Las filas con error no se importaron: corregilas en la planilla y volvé a importarla. Lo que ya está cargado se omite solo.</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Importar desde Excel" onClose={onClose} width={900}
      footer={<>
        <span className="muted small spacer">{items.length ? `${importable.length} de ${items.length} filas se van a importar` : ''}</span>
        <button className="btn" onClick={onClose}>Cancelar</button>
        <button className="btn btn-primary" disabled={!importable.length} onClick={run}>Importar {importable.length || ''} {kind === 'patients' ? 'pacientes' : 'turnos'}</button>
      </>}>
      <div className="seg import-kind">
        <button className={kind === 'patients' ? 'active' : ''} onClick={() => switchKind('patients')}>Pacientes</button>
        <button className={kind === 'appointments' ? 'active' : ''} onClick={() => switchKind('appointments')}>Turnos futuros</button>
      </div>
      <ol className="import-steps small">
        <li>Exportá {kind === 'patients' ? 'tus pacientes' : 'tu agenda'} del sistema que usás hoy a Excel, o usá <button className="link" onClick={template}>nuestra plantilla</button>.</li>
        <li>Copiá la tabla con los títulos y pegala abajo, o subí el archivo CSV. No hace falta que las columnas estén en orden.</li>
        <li>Revisá la vista previa e importá. {kind === 'appointments' ? 'Los pacientes que no estén cargados se registran solos.' : 'Los que ya están cargados se omiten.'}</li>
      </ol>
      <div className="import-input">
        <textarea value={text} onChange={(e) => { setText(e.target.value); setFileName(''); }} rows={5} spellCheck={false}
          placeholder={TEMPLATES[kind].map((r) => r.join('\t')).join('\n')} aria-label="Pegá la tabla acá" />
        <div className="import-side">
          <input ref={fileRef} type="file" accept=".csv,.txt,.tsv,.xls,.xlsx" hidden onChange={(e) => readFile(e.target.files?.[0])} />
          <button className="btn" onClick={() => fileRef.current?.click()}><Icon name="upload" size={15} /> Subir CSV</button>
          <button className="btn" onClick={template}><Icon name="download" size={15} /> Plantilla</button>
          {fileName && <span className="muted small">{fileName}</span>}
        </div>
      </div>

      {result && (
        <>
          <div className="import-summary">
            {[['all', `Todas (${items.length})`], ['ok', `Listas (${count('ok')})`], ['warn', `Con aviso (${count('warn')})`], ['error', `Con error (${count('error')})`], ['dup', `Se omiten (${count('dup')})`]].map(([k, l]) => (
              <button key={k} className={`pill ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
            ))}
          </div>
          {result.header.length > 0 && (
            <p className="muted small">Columnas reconocidas: {Object.keys(result.cols).map((k) => `${LABEL[k] || k} ← “${result.header[result.cols[k]]}”`).join(' · ') || 'ninguna'}</p>
          )}
          <div className="table-card import-table">
            <table className="table compact">
              <thead><tr><th>Fila</th>{kind === 'patients' ? <><th>Paciente</th><th>DNI</th><th>Nacimiento</th><th>Cobertura</th></> : <><th>Turno</th><th>Profesional</th><th>Paciente</th></>}<th>Estado</th></tr></thead>
              <tbody>
                {shown.slice(0, 200).map((i) => (
                  <tr key={i.line}>
                    <td className="mono muted">{i.line}</td>
                    {kind === 'patients' ? (
                      <><td>{i.patient.name || '—'}</td><td className="mono">{i.patient.dni || '—'}</td><td>{i.patient.birth ? i.patient.birth.split('-').reverse().join('/') : '—'}</td><td>{i.patient.insurance}{i.patient.coverage.member ? <small className="muted block">Af. {i.patient.coverage.member}</small> : null}</td></>
                    ) : (
                      <><td className="nowrap">{i.appt ? `${i.appt.day.split('-').reverse().join('/')} · ${i.appt.start}–${i.appt.end}` : '—'}<small className="muted block">{i.appt?.reason}</small></td><td>{state.doctors.find((d) => d.id === i.appt?.doctorId)?.name || '—'}</td><td>{i.patient?.name || '—'}</td></>
                    )}
                    <td><span className={`chip ${CHIP[i.status][0]}`}>{CHIP[i.status][1]}</span>{i.msg && <small className="muted block">{i.msg}</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length > 200 && <p className="muted small center">Se muestran las primeras 200 filas de {shown.length}.</p>}
          </div>
        </>
      )}
    </Modal>
  );
}

const LABEL = { name: 'nombre', first: 'nombre', last: 'apellido', dni: 'DNI', birth: 'nacimiento', sex: 'sexo', phone: 'celular', email: 'mail', coverage: 'obra social', plan: 'plan', member: 'afiliado', day: 'fecha', start: 'hora', end: 'fin', minutes: 'duración', doctor: 'profesional', patient: 'paciente', reason: 'motivo' };
