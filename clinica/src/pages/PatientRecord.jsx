import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { Avatar } from '../components/Layout.jsx';
import { Odontogram, TreatmentPlan } from '../components/Odontogram.jsx';
import Studies from '../components/Studies.jsx';
import PerioExams from '../components/PerioExams.jsx';
import { Upsell, useFeature } from '../components/PlanGate.jsx';
import PatientModal from '../components/PatientModal.jsx';
import { coverageOf } from '../data/coverage.js';
import { ageOf, fmtDate, initials, nowTime, toMin, todayISO, uid, useStore } from '../store.jsx';

function Vital({ icon, label, value, unit, status, tone }) {
  return (
    <div className="card vital">
      <div className="stat-label"><Icon name={icon} size={13} /> {label}</div>
      <div className="vital-value">{value}<small>{unit}</small></div>
      <span className={`chip chip-${tone}`}>{status}</span>
    </div>
  );
}

function TrendChart({ data, target = 7 }) {
  const W = 300, H = 150, pad = { l: 28, r: 10, t: 10, b: 22 };
  const min = 6, max = 10;
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / (data.length - 1);
  const y = (v) => pad.t + ((max - v) * (H - pad.t - pad.b)) / (max - min);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${H - pad.b} L${x(0)},${H - pad.b} Z`;
  const last = data[data.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="trend" role="img" aria-label={`HbA1c bajó de ${data[0].value} a ${last.value} %`}>
      <defs>
        <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--accent)" stopOpacity=".22" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[10, 8, 6].map((v) => (
        <g key={v}><line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="grid" /><text x={0} y={y(v) + 3} className="axis">{v} %</text></g>
      ))}
      <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} className="target" />
      <text x={pad.l + 4} y={y(target) + 12} className="target-label">Objetivo {String(target).replace('.', ',')} %</text>
      <path d={area} fill="url(#area)" />
      <path d={line} className="trend-line" />
      {data.map((d, i) => <text key={d.label} x={x(i)} y={H - 4} textAnchor="middle" className="axis">{d.label}</text>)}
      <circle cx={x(data.length - 1)} cy={y(last.value)} r="4.5" className="trend-dot" />
    </svg>
  );
}

function LabBar({ lab }) {
  // Escala: rango normal ocupa el 25–70 % de la barra
  const span = lab.max - lab.min;
  const pos = Math.max(3, Math.min(97, 25 + ((lab.value - lab.min) / span) * 45));
  const high = lab.value > lab.max;
  const far = lab.value > lab.max + span * 0.3;
  return (
    <div className="lab-row">
      <div><strong>{lab.name}</strong><small>{lab.range}</small></div>
      <span className={`lab-val ${far ? 'bad' : high ? 'warn' : ''}`}>{String(lab.value).replace('.', ',')}{lab.unit}</span>
      <div className="lab-bar"><i style={{ left: `${pos}%` }} /></div>
    </div>
  );
}

const SOAP = [['s', 'Subjetivo'], ['o', 'Objetivo'], ['a', 'Evaluación'], ['p', 'Plan']];
const EMPTY_NOTE = { s: '', o: '', a: '', p: '', tags: [] };

function ConsultNote({ patientId }) {
  const { state, dispatch } = useStore();
  const [note, setNote] = useState(state.notes[patientId] || EMPTY_NOTE);
  const [saved, setSaved] = useState(true);
  const timer = useRef();

  useEffect(() => { setNote(state.notes[patientId] || EMPTY_NOTE); }, [patientId]); // eslint-disable-line

  const change = (k, v) => {
    const next = { ...note, [k]: v };
    setNote(next); setSaved(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { dispatch({ type: 'SAVE_NOTE', patientId, note: next }); setSaved(true); }, 600);
  };

  return (
    <section className="card note">
      <div className="card-head">
        <h3>Evolución</h3>
        <span className="chip chip-green">{saved ? 'Borrador · guardado' : 'Guardando…'}</span>
        <div className="spacer" />
        <button className="link" onClick={() => change('s', note.s || 'Motivo de consulta: ')}>Usar plantilla</button>
      </div>
      {SOAP.map(([k, label]) => (
        <label key={k} className="soap-row">
          <span className="soap-key" title={label}>{k.toUpperCase()}</span>
          <textarea rows={1} value={note[k]} placeholder={label} onChange={(e) => change(k, e.target.value)}
            onInput={(e) => { e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }} />
        </label>
      ))}
      {note.tags?.length > 0 && <div className="tags">{note.tags.map((t, i) => <span key={t} className={`chip ${i === note.tags.length - 1 ? 'chip-green' : ''}`}>{t}</span>)}</div>}
    </section>
  );
}

function PrescriptionModal({ patient, onClose }) {
  const { dispatch, myDoctor } = useStore();
  const [drug, setDrug] = useState('');
  const [dose, setDose] = useState('');
  const allergyHit = patient.allergies.find((a) => drug.toLowerCase().includes(a.name.toLowerCase().slice(0, 5)) || (a.name === 'Penicilina' && /amoxi|ampi/i.test(drug)));
  const save = (e) => {
    e.preventDefault();
    if (!drug.trim()) return;
    dispatch({ type: 'ADD_PRESCRIPTION', rx: { id: uid(), patientId: patient.id, doctorId: myDoctor?.id, drug: drug.trim(), dose: dose.trim() || 'Según indicación', date: `Hoy ${nowTime()}`, status: 'Pendiente' } });
    onClose();
  };
  return (
    <Modal title={`Receta · ${patient.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-dark" form="rx-form">Emitir receta</button></>}>
      <form id="rx-form" className="form" onSubmit={save}>
        <label>Medicamento<input autoFocus value={drug} onChange={(e) => setDrug(e.target.value)} placeholder="Ej.: Amlodipina 10 mg" /></label>
        <label>Indicación<input value={dose} onChange={(e) => setDose(e.target.value)} placeholder="Ej.: 1 vez al día, a la mañana" /></label>
        {allergyHit && <p className="error"><Icon name="alert" size={14} /> Atención: el paciente es alérgico a {allergyHit.name}.</p>}
        <p className="muted small">La receta queda en Farmacia como pendiente de dispensar.</p>
      </form>
    </Modal>
  );
}

const lines = (t) => t.split('\n').map((l) => l.trim()).filter(Boolean);
const splitOn = (l, sep) => { const i = l.indexOf(sep); return i < 0 ? [l, ''] : [l.slice(0, i).trim(), l.slice(i + sep.length).trim()]; };
const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));
const COLORS = ['blue', 'green', 'violet', 'amber'];

function ClinicalModal({ patient, onClose }) {
  const { dispatch } = useStore();
  const v = patient.vitals || {};
  const [f, setF] = useState({
    blood: patient.blood || '',
    conditions: patient.conditions.map((c) => (c.code ? `${c.name} · ${c.code}` : c.name)).join('\n'),
    allergies: patient.allergies.map((a) => (a.detail ? `${a.name}: ${a.detail}` : a.name)).join('\n'),
    meds: patient.meds.map((m) => (m.dose ? `${m.name} · ${m.dose}` : m.name)).join('\n'),
    bp: v.bp || '', hr: v.hr ?? '', temp: v.temp ?? '', spo2: v.spo2 ?? '', weight: v.weight ?? '', height: v.height ?? '',
  });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = (e) => {
    e.preventDefault();
    const weight = num(f.weight); const height = num(f.height);
    const hasVitals = [f.bp, f.hr, f.temp, f.spo2, f.weight].some((x) => String(x).trim() !== '');
    const data = {
      blood: f.blood.trim() || null,
      conditions: lines(f.conditions).map((l) => { const [name, code] = splitOn(l, '·'); return { name, code }; }),
      allergies: lines(f.allergies).map((l) => { const [name, detail] = splitOn(l, ':'); return { name, detail }; }),
      meds: lines(f.meds).map((l, i) => { const [name, dose] = splitOn(l, '·'); return { name, dose, color: COLORS[i % COLORS.length] }; }),
      vitals: hasVitals ? {
        bp: f.bp.trim() || '—', hr: num(f.hr) ?? '—', temp: num(f.temp) ?? '—', spo2: num(f.spo2) ?? '—', weight: weight ?? '—', height,
        bmi: weight && height ? Math.round((weight / (height / 100) ** 2) * 10) / 10 : '—',
      } : null,
    };
    dispatch({ type: 'SAVE_CLINICAL', patientId: patient.id, data });
    onClose();
  };
  return (
    <Modal title={`Datos clínicos · ${patient.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-dark" form="clin-form">Guardar</button></>}>
      <form id="clin-form" className="form" onSubmit={save}>
        <label>Diagnósticos <small className="muted">(uno por línea · «Nombre · código»)</small><textarea rows={3} value={f.conditions} onChange={set('conditions')} placeholder="Diabetes tipo 2 · E11.9" /></label>
        <label>Alergias <small className="muted">(una por línea · «Nombre: detalle»)</small><textarea rows={2} value={f.allergies} onChange={set('allergies')} placeholder="Penicilina: urticaria" /></label>
        <label>Medicación actual <small className="muted">(una por línea · «Nombre · dosis»)</small><textarea rows={3} value={f.meds} onChange={set('meds')} placeholder="Metformina 850 mg · 2 veces al día" /></label>
        <div className="form-grid">
          <label>Grupo y factor<input value={f.blood} onChange={set('blood')} placeholder="0+" /></label>
          <label>Presión<input value={f.bp} onChange={set('bp')} placeholder="120/80" /></label>
          <label>Frec. cardíaca<input inputMode="numeric" value={f.hr} onChange={set('hr')} placeholder="72" /></label>
          <label>Temperatura<input inputMode="decimal" value={f.temp} onChange={set('temp')} placeholder="36,5" /></label>
          <label>SpO₂ %<input inputMode="numeric" value={f.spo2} onChange={set('spo2')} placeholder="98" /></label>
          <label>Peso kg<input inputMode="decimal" value={f.weight} onChange={set('weight')} placeholder="70" /></label>
          <label>Altura cm<input inputMode="numeric" value={f.height} onChange={set('height')} placeholder="165" /></label>
        </div>
      </form>
    </Modal>
  );
}

export default function PatientRecord() {
  const { id } = useParams();
  const { state, base, mode, can, doctorById, loadRecord, dispatch } = useStore();
  const dental = state.clinic.specialty === 'odontologia';
  const [rx, setRx] = useState(false);
  const [edit, setEdit] = useState(false);
  const [editData, setEditData] = useState(false);
  const [tab, setTab] = useState('odo');
  const perioOn = useFeature('perio');
  const p = state.patients.find((x) => x.id === id);
  const needsLoad = Boolean(p && can.clinical && !p.clinicalLoaded);
  useEffect(() => { if (needsLoad) loadRecord(id); }, [id, needsLoad, loadRecord]);
  if (!p) return <div className="card pad">Paciente no encontrado. <Link to={`${base}/pacientes`} className="link">Volver</Link></div>;
  if (!can.clinical) return <PatientCard p={p} />;
  if (!p.clinicalLoaded) return <div className="card pad muted">Abriendo historia clínica…</div>;

  const age = ageOf(p.birth);
  const visits = state.appointments.filter((a) => a.patientId === p.id);
  const today = visits[0];
  const doctor = today && doctorById(today.doctorId);
  const history = p.history || [];
  const meds = [...p.meds, ...state.prescriptions.filter((r) => r.patientId === p.id && r.date.startsWith('Hoy')).map((r) => ({ name: r.drug, dose: r.dose, color: 'green', isNew: true }))];
  const drop = p.hba1c.length > 1 ? (p.hba1c[p.hba1c.length - 1].value - p.hba1c[0].value).toFixed(1).replace('.', ',') : null;
  const bpHigh = p.vitals && Number(String(p.vitals.bp).split('/')[0]) >= 130;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{dental ? 'Ficha odontológica' : 'Historia clínica'}</h1>
          <p className="muted">{today ? `Turno de hoy ${today.start}${doctor?.room ? ` · ${doctor.room}` : ''} · ${today.reason}` : 'Sin turno hoy'}{today?.status === 'in_progress' && ` · en consulta desde ${today.checkIn}`}</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setEditData(true)}><Icon name="user" size={15} /> Datos y cobertura</button>
          <button className="btn" onClick={() => setEdit(true)}><Icon name="edit" size={15} /> {dental ? 'Antecedentes' : 'Datos clínicos'}</button>
          {mode === 'demo' && !dental && <Link className="btn" to={`${base}/turnos`}><Icon name="history" size={15} /> Consultas anteriores</Link>}
          <button className="btn btn-dark" onClick={() => setRx(true)} disabled={!state.doctors.length}><Icon name="pill" size={15} /> Escribir receta</button>
        </div>
      </div>

      <div className="record-grid">
        <aside className="record-side">
          <section className="card profile">
            <div className="profile-avatar"><Avatar text={initials(p.name)} size="xl" />{today?.status === 'in_progress' && <i className="online" />}</div>
            <h2>{p.name}</h2>
            <p className="muted small">{p.sex === 'F' ? 'Mujer' : p.sex === 'M' ? 'Varón' : '—'} · {age.long}{p.birth ? ` · nac. ${fmtDate(p.birth)}` : ''}</p>
            <div className="tags center">
              {p.mrn && <span className="chip chip-blue">{p.mrn}</span>}
              <span className="chip chip-violet">{p.insurance}</span>
              {p.blood && <span className="chip">{p.blood}</span>}
            </div>
            <dl className="facts">
              <dt>{dental ? 'Antecedentes' : 'Diagnósticos'}</dt>
              <dd>{p.conditions.length ? p.conditions.map((c) => <div key={c.name}>{c.name}{c.code ? ` · ${c.code}` : ''}</div>) : <span className="muted">Sin registrar</span>}</dd>
              <dt>Última visita</dt><dd>{p.lastVisit ? fmtDate(p.lastVisit) : '—'}</dd>
              <dt>Teléfono</dt><dd>{p.phone || '—'}</dd>
              {coverageOf(p).member && <><dt>Afiliado</dt><dd className="mono">{coverageOf(p).member}</dd></>}
            </dl>
            {p.allergies.map((a) => a.name && (
              <div key={a.name} className="allergy"><Icon name="alert" size={15} /><div><strong>Alergia: {a.name}</strong><small>{a.detail}</small></div></div>
            ))}
          </section>

          <section className="card meds">
            <h3>Medicación actual</h3>
            {meds.length === 0 && <p className="muted small">Sin medicación registrada.</p>}
            {meds.map((m) => (
              <div key={m.name} className="med">
                <span className={`med-icon tone-${m.color}`}><Icon name="pill" size={14} /></span>
                <div><strong>{m.name}{m.isNew && <em className="chip chip-green">nueva</em>}</strong><small>{m.dose}</small></div>
              </div>
            ))}
          </section>
        </aside>

        <div className="record-main">
          {dental && (
            <div className="seg record-tabs">
              <button type="button" className={tab === 'odo' ? 'active' : ''} onClick={() => setTab('odo')}>Odontograma, plan y estudios</button>
              <button type="button" className={tab === 'perio' ? 'active' : ''} onClick={() => setTab('perio')}>Periodontograma{p.perios?.length ? ` (${p.perios.length})` : ''}</button>
            </div>
          )}
          {dental && tab === 'perio' && !perioOn && <Upsell feature="perio" compact />}
          {dental && tab === 'perio' && perioOn && (
            <PerioExams exams={p.perios || []} title={`Periodontograma · ${p.name}`} today={todayISO()}
              onChange={(perios) => dispatch({ type: 'SET_PERIO', patientId: p.id, perios })} />
          )}
          {dental && tab === 'odo' && <Odontogram patient={p} />}
          {dental && tab === 'odo' && <TreatmentPlan patient={p} />}
          {dental && tab === 'odo' && <Studies patient={p} />}
          {dental ? null : p.vitals ? (
            <div className="vitals">
              <Vital icon="heart" label="Presión" value={p.vitals.bp} unit="mmHg" status={bpHigh ? 'Levemente alta' : 'Normal'} tone={bpHigh ? 'amber' : 'green'} />
              <Vital icon="pulse" label="Frec. cardíaca" value={p.vitals.hr} unit="lpm" status="Normal" tone="green" />
              <Vital icon="thermo" label="Temperatura" value={String(p.vitals.temp).replace('.', ',')} unit="°C" status="Normal" tone="green" />
              <Vital icon="drop" label="SpO₂" value={p.vitals.spo2} unit="%" status="Normal" tone="green" />
              <Vital icon="scale" label="IMC" value={String(p.vitals.bmi).replace('.', ',')} unit="" status={`${String(p.vitals.weight).replace('.', ',')} kg`} tone="amber" />
            </div>
          ) : (
            <div className="card pad muted">Todavía no se cargaron signos vitales. <button className="link" onClick={() => setEdit(true)}>Cargarlos</button></div>
          )}

          {!dental && (p.hba1c.length > 1 || p.labs.length > 0) && (
            <div className="two-col">
              {p.hba1c.length > 1 && (
                <section className="card">
                  <div className="card-head"><h3>Evolución HbA1c</h3><div className="spacer" /><span className="chip chip-green">{drop} desde enero</span></div>
                  <TrendChart data={p.hba1c} />
                </section>
              )}
              {p.labs.length > 0 && (
                <section className="card">
                  <div className="card-head"><h3>Laboratorio · hoy</h3><div className="spacer" /><Link to={`${base}/laboratorio`} className="link">Informe completo</Link></div>
                  {p.labs.map((l) => <LabBar key={l.name} lab={l} />)}
                </section>
              )}
            </div>
          )}

          {!dental && <Studies patient={p} />}

          <ConsultNote patientId={p.id} />

          {visits.length > 0 && (
            <section className="card card-pad">
              <div className="card-head"><h3>Turnos de hoy</h3></div>
              <table className="table">
                <tbody>
                  {visits.sort((x, y) => toMin(x.start) - toMin(y.start)).map((v) => (
                    <tr key={v.id}><td>{v.start}–{v.end}</td><td>{doctorById(v.doctorId)?.name || '—'}</td><td>{v.reason}</td><td><StatusChip status={v.status} /></td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {history.length > 0 && (
            <section className="card card-pad">
              <div className="card-head"><h3>Consultas anteriores</h3></div>
              {history.map((h, i) => (
                <div key={i} className="history-item">
                  <strong>{fmtDate(h.day)}</strong>
                  {SOAP.map(([k, label]) => h[k] && <p key={k}><span className="muted">{label}:</span> {h[k]}</p>)}
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
      {edit && <ClinicalModal patient={p} onClose={() => setEdit(false)} />}
      {editData && <PatientModal patient={p} onClose={() => setEditData(false)} />}
      {rx && <PrescriptionModal patient={p} onClose={() => setRx(false)} />}
    </>
  );
}

// Vista para recepción y administración: solo datos de contacto y turnos, sin información clínica
function PatientCard({ p }) {
  const { state, doctorById } = useStore();
  const [edit, setEdit] = useState(false);
  const c = coverageOf(p);
  const visits = [...state.appointments, ...(state.upcoming || [])].filter((a) => a.patientId === p.id)
    .sort((x, y) => (x.day || '').localeCompare(y.day || '') || toMin(x.start) - toMin(y.start));
  return (
    <>
      <div className="page-head">
        <div><h1>{p.name}</h1><p className="muted">Datos administrativos · la historia clínica, el odontograma y los estudios solo los ven los profesionales</p></div>
        <button className="btn" onClick={() => setEdit(true)}><Icon name="edit" size={15} /> Editar datos</button>
      </div>
      <section className="card card-pad patient-card">
        <dl className="facts">
          <dt>Historia clínica</dt><dd className="mono">{p.mrn || '…'}</dd>
          {p.dni && <><dt>DNI</dt><dd className="mono">{p.dni}</dd></>}
          <dt>Edad</dt><dd>{ageOf(p.birth).long} · nac. {fmtDate(p.birth)}</dd>
          <dt>Cobertura</dt><dd>{p.insurance}</dd>
          <dt>N.º de afiliado</dt><dd className="mono">{c.member || <span className="muted">{c.name === 'Particular' ? '—' : 'sin cargar'}</span>}</dd>
          <dt>Teléfono</dt><dd>{p.phone || '—'}</dd>
          {p.email && <><dt>Mail</dt><dd>{p.email}</dd></>}
        </dl>
        {visits.length > 0 && (
          <table className="table">
            <tbody>
              {visits.map((v) => <tr key={v.id}><td className="nowrap">{v.day ? fmtDate(v.day, { day: 'numeric', month: 'short' }) : 'Hoy'} · {v.start}</td><td>{doctorById(v.doctorId)?.name || '—'}</td><td>{v.reason}</td><td><StatusChip status={v.status} /></td></tr>)}
            </tbody>
          </table>
        )}
      </section>
      {edit && <PatientModal patient={p} onClose={() => setEdit(false)} />}
    </>
  );
}

export const STATUS = {
  done: ['Atendido', 'green'], in_progress: ['En consulta', 'blue'], waiting: ['En espera', 'amber'], booked: ['Reservado', ''], no_show: ['Ausente', 'red'], cancelled: ['Cancelado', 'gray'],
};
export const StatusChip = ({ status }) => { const [l, t] = STATUS[status] || [status, '']; return <span className={`chip chip-${t}`}>{l}</span>; };
