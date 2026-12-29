import { useState } from 'react';
import { coverageOf } from '../data/coverage.js';
import { DENTAL_SERVICES, serviceById } from '../data/dental.js';
import { ageOf, money, uid, useStore } from '../store.jsx';
import Icon from './Icon.jsx';

// Numeración FDI. Cuadrantes 1 y 4 (derecha del paciente) se dibujan a la izquierda.
const PERMANENT = { upper: [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28], lower: [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38] };
const PRIMARY = { upper: [55, 54, 53, 52, 51, 61, 62, 63, 64, 65], lower: [85, 84, 83, 82, 81, 71, 72, 73, 74, 75] };
export const FACE_NAMES = { V: 'Vestibular', L: 'Lingual/Palatina', M: 'Mesial', D: 'Distal', O: 'Oclusal/Incisal' };

const FACE_TOOLS = {
  caries: { label: 'Caries', hint: 'a tratar', color: 'var(--odo-red)' },
  restauracion: { label: 'Restauración', hint: 'existente', color: 'var(--odo-blue)' },
  sellante: { label: 'Sellante', hint: '', color: 'var(--odo-green)' },
};
const TOOTH_TOOLS = {
  extraccion: { label: 'Extracción', hint: 'indicada' },
  ausente: { label: 'Ausente', hint: '' },
  corona: { label: 'Corona', hint: '' },
  endodoncia: { label: 'Conducto', hint: 'realizado' },
  implante: { label: 'Implante', hint: '' },
};

const quadrant = (n) => Math.floor(n / 10);
const isUpper = (n) => [1, 2, 5, 6].includes(quadrant(n));
// Mesial mira hacia la línea media: a la derecha en cuadrantes 1/4/5/8, a la izquierda en 2/3/6/7
const mesialRight = (n) => [1, 4, 5, 8].includes(quadrant(n));

// Cara dibujada en cada posición (arriba, abajo, izquierda, derecha, centro)
const layout = (n) => ({
  top: isUpper(n) ? 'V' : 'L',
  bottom: isUpper(n) ? 'L' : 'V',
  left: mesialRight(n) ? 'D' : 'M',
  right: mesialRight(n) ? 'M' : 'D',
  center: 'O',
});

const S = 34; // tamaño de cada pieza
const IN = 11; // margen del cuadrado central
const POLY = {
  top: `0,0 ${S},0 ${S - IN},${IN} ${IN},${IN}`,
  bottom: `${IN},${S - IN} ${S - IN},${S - IN} ${S},${S} 0,${S}`,
  left: `0,0 ${IN},${IN} ${IN},${S - IN} 0,${S}`,
  right: `${S},0 ${S},${S} ${S - IN},${S - IN} ${S - IN},${IN}`,
  center: `${IN},${IN} ${S - IN},${IN} ${S - IN},${S - IN} ${IN},${S - IN}`,
};

function Tooth({ n, data = {}, onFace, readOnly }) {
  const pos = layout(n);
  const faces = data.faces || {};
  const st = data.state;
  const gone = st === 'ausente' || st === 'implante';
  return (
    <div className={`tooth ${st ? `tooth-${st}` : ''}`}>
      {isUpper(n) && <span className="tooth-num">{n}</span>}
      <svg viewBox={`-3 -3 ${S + 6} ${S + 6}`} width={S + 6} height={S + 6} role="group" aria-label={`Pieza ${n}`}>
        {Object.entries(POLY).map(([k, pts]) => {
          const face = pos[k];
          const val = faces[face];
          return (
            <polygon key={k} points={pts} className={`face ${val ? `face-${val}` : ''} ${gone ? 'face-gone' : ''}`}
              onClick={readOnly ? undefined : () => onFace(n, face)}>
              <title>{`Pieza ${n} · ${FACE_NAMES[face]}${val ? ` · ${FACE_TOOLS[val].label}` : ''}`}</title>
            </polygon>
          );
        })}
        {st === 'corona' && <circle cx={S / 2} cy={S / 2} r={S / 2 + 1.5} className="mark-blue" />}
        {(st === 'ausente' || st === 'extraccion') && (
          <g className={st === 'ausente' ? 'mark-blue' : 'mark-red'}><line x1="2" y1="2" x2={S - 2} y2={S - 2} /><line x1={S - 2} y1="2" x2="2" y2={S - 2} /></g>
        )}
        {st === 'endodoncia' && <line x1={S / 2} y1="-2" x2={S / 2} y2={S + 2} className="mark-blue" />}
        {st === 'implante' && <text x={S / 2} y={S / 2 + 5} textAnchor="middle" className="mark-text">IMP</text>}
      </svg>
      {!isUpper(n) && <span className="tooth-num">{n}</span>}
    </div>
  );
}

function Row({ teeth, data, onFace, readOnly }) {
  const half = teeth.length / 2;
  return (
    <div className="odo-row">
      <div className="odo-half">{teeth.slice(0, half).map((n) => <Tooth key={n} n={n} data={data[n]} onFace={onFace} readOnly={readOnly} />)}</div>
      <div className="odo-mid" />
      <div className="odo-half">{teeth.slice(half).map((n) => <Tooth key={n} n={n} data={data[n]} onFace={onFace} readOnly={readOnly} />)}</div>
    </div>
  );
}

export function Odontogram({ patient }) {
  const { dispatch, can } = useStore();
  const [tool, setTool] = useState('caries');
  const [primary, setPrimary] = useState(() => ageOf(patient.birth).n < 13);
  const teeth = patient.teeth || {};
  const readOnly = !can.clinical;

  const onFace = (n, face) => {
    const t = teeth[n] || {};
    if (tool === 'borrar') {
      if (t.faces?.[face]) dispatch({ type: 'SET_TOOTH', patientId: patient.id, tooth: n, face, value: null });
      else if (t.state) dispatch({ type: 'SET_TOOTH', patientId: patient.id, tooth: n, value: null });
    } else if (FACE_TOOLS[tool]) {
      dispatch({ type: 'SET_TOOTH', patientId: patient.id, tooth: n, face, value: t.faces?.[face] === tool ? null : tool });
    } else {
      dispatch({ type: 'SET_TOOTH', patientId: patient.id, tooth: n, value: t.state === tool ? null : tool });
    }
  };

  const all = Object.values(teeth);
  const count = (v) => all.reduce((s, t) => s + Object.values(t.faces || {}).filter((x) => x === v).length, 0);
  const caries = all.filter((t) => Object.values(t.faces || {}).includes('caries')).length;
  const summary = [
    caries && `${caries} ${caries === 1 ? 'pieza con caries' : 'piezas con caries'}`,
    all.filter((t) => t.state === 'extraccion').length && `${all.filter((t) => t.state === 'extraccion').length} extracción indicada`,
    count('restauracion') && `${count('restauracion')} caras restauradas`,
    all.filter((t) => t.state === 'ausente').length && `${all.filter((t) => t.state === 'ausente').length} ausente`,
  ].filter(Boolean);

  const set = primary ? PRIMARY : PERMANENT;
  return (
    <section className="card card-pad odo">
      <div className="card-head">
        <h3>Odontograma</h3>
        {summary.length > 0 && <span className="muted small">{summary.join(' · ')}</span>}
        <div className="spacer" />
        <div className="seg">
          <button className={!primary ? 'active' : ''} onClick={() => setPrimary(false)}>Permanentes</button>
          <button className={primary ? 'active' : ''} onClick={() => setPrimary(true)}>Temporarios</button>
        </div>
      </div>

      {!readOnly && (
        <div className="odo-tools" role="toolbar" aria-label="Herramienta del odontograma">
          {Object.entries(FACE_TOOLS).map(([k, t]) => (
            <button key={k} className={`odo-tool ${tool === k ? 'on' : ''}`} onClick={() => setTool(k)} aria-pressed={tool === k}>
              <i className="swatch" style={{ background: t.color }} /> {t.label}{t.hint && <small> {t.hint}</small>}
            </button>
          ))}
          <span className="odo-sep" />
          {Object.entries(TOOTH_TOOLS).map(([k, t]) => (
            <button key={k} className={`odo-tool ${tool === k ? 'on' : ''}`} onClick={() => setTool(k)} aria-pressed={tool === k}>
              <i className={`glyph glyph-${k}`} /> {t.label}{t.hint && <small> {t.hint}</small>}
            </button>
          ))}
          <span className="odo-sep" />
          <button className={`odo-tool ${tool === 'borrar' ? 'on' : ''}`} onClick={() => setTool('borrar')} aria-pressed={tool === 'borrar'}><Icon name="x" size={13} /> Borrar</button>
        </div>
      )}

      <div className="odo-chart">
        <div className="odo-labels"><span>Derecha del paciente</span><span>Izquierda del paciente</span></div>
        <Row teeth={set.upper} data={teeth} onFace={onFace} readOnly={readOnly} />
        <div className="odo-arch" />
        <Row teeth={set.lower} data={teeth} onFace={onFace} readOnly={readOnly} />
      </div>
      <p className="muted small odo-help">Elegí una herramienta y tocá la cara de la pieza. Rojo: a realizar · Azul: existente o realizado. Las piezas se numeran con el sistema internacional (FDI).</p>
    </section>
  );
}

export function TreatmentPlan({ patient }) {
  const { state, dispatch } = useStore();
  const plan = patient.plan || [];
  const cov = coverageOf(patient).name;
  const codes = state.nomenclador?.[cov] || [];
  const codeFor = (service) => codes.find((x) => x.service === service)?.code || '';
  const [f, setF] = useState({ tooth: '', service: 'obturacion', faces: [], code: codeFor('obturacion') });
  const svc = serviceById(f.service);
  const price = (i) => serviceById(i.service)?.price || 0;
  const pending = plan.filter((i) => i.status !== 'realizado').reduce((s, i) => s + price(i), 0);
  const done = plan.filter((i) => i.status === 'realizado').reduce((s, i) => s + price(i), 0);

  const add = (e) => {
    e.preventDefault();
    const tooth = f.tooth ? Number(f.tooth) : null;
    dispatch({ type: 'ADD_TREATMENT', patientId: patient.id, item: { id: uid(), tooth, service: f.service, faces: svc?.faces ? f.faces : [], status: 'pendiente', code: f.code || null } });
    if (tooth && svc?.faces && f.faces.length && ['obturacion'].includes(f.service)) {
      f.faces.forEach((face) => dispatch({ type: 'SET_TOOTH', patientId: patient.id, tooth, face, value: 'caries' }));
    }
    if (tooth && f.service === 'extraccion') dispatch({ type: 'SET_TOOTH', patientId: patient.id, tooth, value: 'extraccion' });
    setF({ tooth: '', service: f.service, faces: [], code: codeFor(f.service) });
  };
  const toggleFace = (k) => setF({ ...f, faces: f.faces.includes(k) ? f.faces.filter((x) => x !== k) : [...f.faces, k] });

  return (
    <section className="card card-pad plan">
      <div className="card-head">
        <h3>Plan de tratamiento</h3>
        <div className="spacer" />
        <span className="chip chip-amber">Pendiente {money(pending)}</span>
        <span className="chip chip-green">Realizado {money(done)}</span>
      </div>
      {plan.length === 0 && <p className="muted small">Todavía no hay tratamientos cargados.</p>}
      {plan.length > 0 && (
        <div className="table-scroll"><table className="table">
          <thead><tr><th>Pieza</th>{codes.length > 0 && <th>Código {cov}</th>}<th>Prestación</th><th>Caras</th><th className="right">Precio</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {plan.map((i) => (
              <tr key={i.id} className={i.status === 'realizado' ? 'row-done' : ''}>
                <td className="mono">{i.tooth || '—'}</td>
                {codes.length > 0 && <td className="mono">{i.code || codeFor(i.service) || <span className="chip chip-amber chip-xs">sin código</span>}</td>}
                <td>{serviceById(i.service)?.name || i.service}</td>
                <td>{i.faces?.length ? i.faces.join('-') : '—'}</td>
                <td className="right">{money(price(i))}</td>
                <td>
                  <button className={`chip chip-btn ${i.status === 'realizado' ? 'chip-green' : 'chip-amber'}`}
                    onClick={() => dispatch({ type: 'SET_TREATMENT', patientId: patient.id, id: i.id, status: i.status === 'realizado' ? 'pendiente' : 'realizado' })}
                    title={i.status === 'realizado' ? 'Volver a pendiente' : 'Marcar como realizado'}>
                    {i.status === 'realizado' ? 'Realizado' : 'Pendiente'}
                  </button>
                </td>
                <td className="right"><button className="icon-btn" aria-label="Quitar" onClick={() => dispatch({ type: 'REMOVE_TREATMENT', patientId: patient.id, id: i.id })}><Icon name="x" size={13} /></button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <form className="plan-add" onSubmit={add}>
        <label>Pieza<input inputMode="numeric" value={f.tooth} onChange={(e) => setF({ ...f, tooth: e.target.value.replace(/\D/g, '').slice(0, 2) })} placeholder="Ej.: 46" /></label>
        <label>Prestación
          <select value={f.service} onChange={(e) => setF({ ...f, service: e.target.value, faces: [], code: codeFor(e.target.value) })}>
            {DENTAL_SERVICES.map((s) => <option key={s.id} value={s.id}>{s.name} · {money(s.price)}</option>)}
          </select>
        </label>
        {codes.length > 0 && (
          <label>Código {cov}
            <select value={f.code} onChange={(e) => { const n = codes.find((x) => x.code === e.target.value); setF({ ...f, code: e.target.value, ...(n?.service && n.service !== f.service ? { service: n.service, faces: [] } : {}) }); }}>
              <option value="">Sin código</option>
              {codes.filter((x) => x.code).map((x) => <option key={x.code} value={x.code}>{x.code} · {x.name.length > 38 ? `${x.name.slice(0, 38)}…` : x.name}</option>)}
            </select>
          </label>
        )}
        {svc?.faces && (
          <div className="plan-faces" role="group" aria-label="Caras">
            {Object.keys(FACE_NAMES).map((k) => (
              <button type="button" key={k} className={`face-btn ${f.faces.includes(k) ? 'on' : ''}`} onClick={() => toggleFace(k)} title={FACE_NAMES[k]}>{k}</button>
            ))}
          </div>
        )}
        <button className="btn btn-dark"><Icon name="plus" size={14} /> Agregar</button>
      </form>
      <p className="muted small">Precios de referencia de la demo: cada consultorio carga los suyos. Al marcar un tratamiento como realizado, el odontograma se actualiza solo.</p>
    </section>
  );
}
