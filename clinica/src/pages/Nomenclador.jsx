import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { COVERAGES, coverageOf } from '../data/coverage.js';
import { DENTAL_SERVICES, serviceById } from '../data/dental.js';
import { fmtDate, money, todayISO, useStore } from '../store.jsx';

const BILLABLE = COVERAGES.filter((c) => !['Particular', 'Otra'].includes(c.name)).map((c) => c.name);
const num = (v) => Number(String(v ?? '').replace(/\$|\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0;

// Lee texto pegado desde Excel (tabulado) o un CSV (; o ,). Columnas: código, descripción, valor, coseguro
export function parseNomenclador(text) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const rows = lines.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')));
  const header = rows[0].map((h) => h.toLowerCase());
  const looksHeader = header.some((h) => /c[oó]d|descrip|prestaci|valor|importe|coseguro/.test(h));
  const idx = (re, fallback) => { const i = header.findIndex((h) => re.test(h)); return looksHeader && i >= 0 ? i : fallback; };
  const iCode = idx(/c[oó]d/, 0); const iName = idx(/descrip|prestaci|nombre/, 1);
  const iValue = idx(/valor|importe|honorario|precio/, 2); const iCopay = idx(/coseguro|copago/, 3);
  return (looksHeader ? rows.slice(1) : rows)
    .filter((r) => r[iCode])
    .map((r) => ({ code: r[iCode], name: r[iName] || '', service: guessService(r[iName] || ''), value: num(r[iValue]), copay: num(r[iCopay]) }));
}

const guessService = (name) => {
  const n = name.toLowerCase();
  if (/consulta|examen/.test(n) && !/urgencia/.test(n)) return 'consulta';
  if (/composite|obturaci|restauraci/.test(n)) return 'obturacion';
  if (/conducto|endodoncia/.test(n)) return 'conducto';
  if (/tartrect|limpieza|profilaxis/.test(n)) return 'limpieza';
  if (/sellante/.test(n)) return 'sellante';
  if (/radiograf/.test(n)) return 'radiografia';
  if (/extracci/.test(n)) return 'extraccion';
  if (/corona/.test(n)) return 'corona';
  if (/implante/.test(n)) return 'implante';
  return null;
};

const csvCell = (v) => { const s = String(v ?? ''); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const downloadCsv = (name, rows) => {
  const text = '\ufeff' + rows.map((r) => r.map(csvCell).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

function ImportModal({ coverage, onClose, onImport }) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState('replace');
  const file = useRef(null);
  const rows = useMemo(() => parseNomenclador(text), [text]);
  const readFile = async (f) => { if (f) setText(await f.text()); };
  return (
    <Modal title={`Importar nomenclador de ${coverage}`} onClose={onClose} width={760}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!rows.length} onClick={() => onImport(rows, mode)}>Importar {rows.length || ''} {rows.length === 1 ? 'código' : 'códigos'}</button></>}>
      <div className="form">
        <p className="muted small">Copiá las filas desde Excel (código, descripción, valor y coseguro) y pegalas acá, o elegí un archivo CSV. La primera fila puede ser de títulos.</p>
        <textarea className="paste-area" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Código\tDescripción\tValor\tCoseguro\n01.01\tConsulta\t9500\t0\n02.08\tRestauración con composite\t21000\t3000'} />
        <div className="row">
          <button type="button" className="btn btn-sm" onClick={() => file.current?.click()}><Icon name="upload" size={13} /> Elegir archivo CSV</button>
          <input ref={file} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => { readFile(e.target.files[0]); e.target.value = ''; }} />
          <div className="spacer" />
          <div className="seg">
            <button type="button" className={mode === 'replace' ? 'active' : ''} onClick={() => setMode('replace')}>Reemplazar todo</button>
            <button type="button" className={mode === 'merge' ? 'active' : ''} onClick={() => setMode('merge')}>Agregar y actualizar</button>
          </div>
        </div>
        {rows.length > 0 && (
          <div className="table-scroll preview-box">
            <table className="table">
              <thead><tr><th>Código</th><th>Descripción</th><th className="right">Valor</th><th className="right">Coseguro</th><th>Prestación</th></tr></thead>
              <tbody>{rows.slice(0, 8).map((r, i) => <tr key={i}><td className="mono">{r.code}</td><td>{r.name}</td><td className="right">{money(r.value)}</td><td className="right">{money(r.copay)}</td><td className="muted">{serviceById(r.service)?.name || '—'}</td></tr>)}</tbody>
            </table>
            {rows.length > 8 && <p className="muted small">… y {rows.length - 8} más.</p>}
          </div>
        )}
      </div>
    </Modal>
  );
}

export default function Nomenclador() {
  const { state, dispatch } = useStore();
  const all = state.nomenclador || {};
  const [cov, setCov] = useState(Object.keys(all)[0] || 'OSDE');
  const [q, setQ] = useState('');
  const [importing, setImporting] = useState(false);
  const [tab, setTab] = useState('codigos');
  const items = all[cov] || [];
  const save = (next) => dispatch({ type: 'SET_NOMENCLADOR', coverage: cov, items: next });
  const upd = (i, k, v) => save(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const shown = items.map((x, i) => [x, i]).filter(([x]) => !q || `${x.code} ${x.name}`.toLowerCase().includes(q.toLowerCase()));
  const doImport = (rows, mode) => {
    if (mode === 'replace') save(rows);
    else { const map = new Map(items.map((x) => [x.code, x])); rows.forEach((r) => map.set(r.code, { ...map.get(r.code), ...r, service: r.service || map.get(r.code)?.service || null })); save([...map.values()]); }
    setImporting(false);
  };

  return (
    <>
      <div className="page-head">
        <div><h1>Nomenclador y liquidación</h1><p className="muted">Los códigos de cada obra social, y lo que hay que presentarle cada mes</p></div>
      </div>
      <div className="agenda-bar">
        <div className="tabs" role="tablist">
          {[...new Set([...Object.keys(all), ...BILLABLE])].map((c) => (
            <button key={c} role="tab" className={cov === c ? 'active' : ''} onClick={() => setCov(c)}>{c}{all[c]?.length ? <span className="count-pill">{all[c].length}</span> : null}</button>
          ))}
        </div>
        <div className="seg">
          <button className={tab === 'codigos' ? 'active' : ''} onClick={() => setTab('codigos')}>Códigos</button>
          <button className={tab === 'liquidacion' ? 'active' : ''} onClick={() => setTab('liquidacion')}>Liquidación del mes</button>
        </div>
      </div>

      {tab === 'codigos' ? (
        <section className="card table-card">
          <div className="card-head card-pad-x">
            <h3>Nomenclador de {cov}</h3>
            <span className="muted small">{items.length} códigos</span>
            <div className="spacer" />
            <div className="search search-inline"><Icon name="search" size={14} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar código o prestación" /></div>
            <button className="btn btn-sm" onClick={() => setImporting(true)}><Icon name="upload" size={13} /> Importar desde Excel</button>
            <button className="btn btn-sm" disabled={!items.length} onClick={() => downloadCsv(`nomenclador-${cov}.csv`, [['Código', 'Descripción', 'Valor', 'Coseguro', 'Prestación'], ...items.map((x) => [x.code, x.name, x.value, x.copay, serviceById(x.service)?.name || ''])])}>Exportar</button>
          </div>
          <div className="table-scroll">
            <table className="table nom-table">
              <thead><tr><th style={{ width: 110 }}>Código</th><th>Descripción</th><th style={{ width: 210 }}>Se usa para</th><th className="right" style={{ width: 120 }}>Valor {cov}</th><th className="right" style={{ width: 110 }}>Coseguro</th><th /></tr></thead>
              <tbody>
                {!items.length && <tr><td colSpan={6} className="muted empty-row">Todavía no hay códigos de {cov}. Importalos desde Excel o agregalos de a uno.</td></tr>}
                {shown.map(([x, i]) => (
                  <tr key={i}>
                    <td><input className="cell mono" value={x.code} onChange={(e) => upd(i, 'code', e.target.value)} aria-label="Código" /></td>
                    <td><input className="cell" value={x.name} onChange={(e) => upd(i, 'name', e.target.value)} aria-label="Descripción" /></td>
                    <td>
                      <select className="cell" value={x.service || ''} onChange={(e) => upd(i, 'service', e.target.value || null)} aria-label="Prestación del sistema">
                        <option value="">— elegir al cargar —</option>
                        {DENTAL_SERVICES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </td>
                    <td><input className="cell right" inputMode="numeric" value={x.value ? x.value.toLocaleString('es-AR') : ''} onChange={(e) => upd(i, 'value', num(e.target.value))} aria-label="Valor" /></td>
                    <td><input className="cell right" inputMode="numeric" value={x.copay ? x.copay.toLocaleString('es-AR') : ''} placeholder="0" onChange={(e) => upd(i, 'copay', num(e.target.value))} aria-label="Coseguro" /></td>
                    <td className="right"><button className="icon-btn" aria-label="Quitar código" onClick={() => save(items.filter((_, j) => j !== i))}><Icon name="x" size={13} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-pad-x" style={{ paddingBottom: 14 }}>
            <button className="btn btn-sm" onClick={() => save([...items, { code: '', name: '', service: null, value: 0, copay: 0 }])}><Icon name="plus" size={13} /> Agregar código</button>
            <p className="muted small">«Se usa para» vincula el código con una prestación del plan de tratamiento: cuando a un paciente de {cov} se le carga esa prestación, el código se pone solo. Los códigos y valores de la demo son ilustrativos.</p>
          </div>
        </section>
      ) : <Liquidacion coverage={cov} />}
      {importing && <ImportModal coverage={cov} onClose={() => setImporting(false)} onImport={doImport} />}
    </>
  );
}

function Liquidacion({ coverage }) {
  const { state, loadDone } = useStore();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  // En la app real, lo realizado en el mes se pide al servidor (incluye pacientes cuya ficha no se abrió)
  useEffect(() => {
    if (!loadDone) return;
    const [y, m] = month.split('-').map(Number);
    loadDone(`${month}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10));
  }, [loadDone, month]);
  const codes = state.nomenclador?.[coverage] || [];
  const byCode = (c) => codes.find((x) => x.code === c);
  const tokenFor = (p, day) => [...state.appointments, ...(state.upcoming || [])].find((a) => a.patientId === p.id && (a.day || todayISO()) === day && a.auth?.token)?.auth.token;
  const rows = state.patients.filter((p) => coverageOf(p).name === coverage).flatMap((p) => ((state.doneByPatient ? state.doneByPatient[p.id] : p.plan) || [])
    .filter((i) => i.status === 'realizado' && i.doneAt?.startsWith(month))
    .map((i) => {
      const n = byCode(i.code) || codes.find((x) => x.service === i.service);
      return { p, i, code: n?.code || '', name: n?.name || serviceById(i.service)?.name || i.service, value: n?.value || 0, copay: n?.copay || 0, token: tokenFor(p, i.doneAt) || i._token };
    }))
    .sort((a, b) => a.i.doneAt.localeCompare(b.i.doneAt));
  const missing = rows.filter((r) => !r.code).length;
  const total = rows.reduce((s, r) => s + r.value, 0);
  const copays = rows.reduce((s, r) => s + r.copay, 0);
  const raw = new Date(`${month}-15T12:00:00`).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  const label = raw.charAt(0).toUpperCase() + raw.slice(1);
  const exportCsv = () => downloadCsv(`liquidacion-${coverage}-${month}.csv`, [
    ['Fecha', 'Paciente', 'DNI', 'Plan', 'N.º afiliado', 'Código', 'Prestación', 'Pieza', 'Caras', 'Token', 'Valor', 'Coseguro'],
    ...rows.map((r) => [fmtDate(r.i.doneAt), r.p.name, r.p.dni || '', coverageOf(r.p).plan || '', coverageOf(r.p).member || '', r.code, r.name, r.i.tooth || '', (r.i.faces || []).join('-'), r.token || '', r.value, r.copay]),
  ]);
  return (
    <section className="card table-card">
      <div className="card-head card-pad-x">
        <h3>Liquidación {coverage} · {label}</h3>
        <div className="spacer" />
        <input type="month" className="select" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mes" />
        <button className="btn btn-sm btn-primary" disabled={!rows.length} onClick={exportCsv}>Exportar para presentar</button>
      </div>
      <div className="liq-sum card-pad-x">
        <span><strong>{rows.length}</strong> prestaciones</span>
        <span>A cobrar a {coverage}: <strong>{money(total)}</strong></span>
        <span>Coseguros: <strong>{money(copays)}</strong></span>
        {missing > 0 && <span className="chip chip-amber">{missing} sin código</span>}
      </div>
      <div className="table-scroll">
        <table className="table">
          <thead><tr><th>Fecha</th><th>Paciente</th><th>Afiliado</th><th>Código</th><th>Prestación</th><th>Pieza</th><th>Token</th><th className="right">Valor</th></tr></thead>
          <tbody>
            {!rows.length && <tr><td colSpan={8} className="muted empty-row">No hay prestaciones realizadas a pacientes de {coverage} en {label}. Se suman solas al marcar «Realizado» en el plan de tratamiento.</td></tr>}
            {rows.map((r) => (
              <tr key={r.i.id}>
                <td className="nowrap">{fmtDate(r.i.doneAt, { day: 'numeric', month: 'short' })}</td>
                <td>{r.p.name}</td>
                <td className="mono small">{coverageOf(r.p).member || '—'}</td>
                <td className="mono">{r.code || <span className="chip chip-amber chip-xs">falta</span>}</td>
                <td>{r.name}{r.i.faces?.length ? <small className="muted"> · caras {r.i.faces.join('-')}</small> : null}</td>
                <td className="mono">{r.i.tooth || '—'}</td>
                <td className="mono small">{r.token || <span className="muted">—</span>}</td>
                <td className="right">{money(r.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
