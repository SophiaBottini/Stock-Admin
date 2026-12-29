import { useEffect, useRef, useState } from 'react';
import Icon from './Icon.jsx';
import Modal from './Modal.jsx';
import * as localFiles from '../lib/files.js';

// Dónde viven los archivos: en la demo, en este navegador; en la app real, en la nube (lo da el store)
const useFiles = () => useStore().files || { put: async (key, blob) => { await localFiles.putFile(key, blob); return key; }, get: localFiles.getFile, del: localFiles.delFile };
import { fmtDate, todayISO, uid, useStore } from '../store.jsx';

export const STUDY_TYPES = [
  ['Radiografía panorámica', 'rx'], ['Radiografía periapical', 'rx'], ['Radiografía bite-wing', 'rx'], ['Tomografía (CBCT)', 'rx'],
  ['Telerradiografía', 'rx'], ['Fotografía clínica', 'foto'], ['Análisis de sangre', 'lab'], ['Otro análisis', 'lab'],
  ['Informe o derivación', 'doc'], ['Consentimiento firmado', 'doc'], ['Otro', 'doc'],
];
const GROUPS = [['all', 'Todos'], ['rx', 'Radiografías'], ['foto', 'Fotos'], ['lab', 'Laboratorio'], ['doc', 'Documentos']];
const groupOf = (type) => STUDY_TYPES.find(([t]) => t === type)?.[1] || 'doc';
const MAX_MB = 15;
const isImage = (s) => s.mime?.startsWith('image/');
const isPdf = (s) => s.mime === 'application/pdf';
const kb = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

// Adivina el tipo por el nombre del archivo
const guessType = (name, mime) => {
  const n = name.toLowerCase();
  if (/pano|opg|orto/.test(n)) return 'Radiografía panorámica';
  if (/periap|rx|radiog/.test(n)) return 'Radiografía periapical';
  if (/tomo|cbct|dicom/.test(n)) return 'Tomografía (CBCT)';
  if (/sangre|hemo|labo|analisis|análisis|coagul/.test(n)) return 'Análisis de sangre';
  if (/consent/.test(n)) return 'Consentimiento firmado';
  if (mime?.startsWith('image/')) return 'Fotografía clínica';
  return 'Informe o derivación';
};

// URL para mostrar el archivo: los de ejemplo vienen con la app; los subidos, de IndexedDB
function useFileUrl(study) {
  const files = useFiles();
  const [url, setUrl] = useState(study.src ? `${import.meta.env.BASE_URL}${study.src}` : null);
  useEffect(() => {
    if (study.src || !study.fileKey) return undefined;
    let u; let alive = true;
    files.get(study.fileKey).then((blob) => { if (alive && blob) { u = URL.createObjectURL(blob); setUrl(u); } }).catch(() => {});
    return () => { alive = false; if (u) URL.revokeObjectURL(u); };
  }, [study.src, study.fileKey]);
  return url;
}

function Thumb({ study, onOpen }) {
  const url = useFileUrl(study);
  return (
    <button type="button" className="study" onClick={onOpen} title={`Abrir ${study.name}`}>
      <span className={`study-thumb ${isImage(study) ? 'is-img' : ''}`}>
        {isImage(study) && url ? <img src={url} alt="" loading="lazy" /> : <span className="study-doc"><Icon name="file" size={26} /><b>{isPdf(study) ? 'PDF' : (study.name.split('.').pop() || '').toUpperCase().slice(0, 4)}</b></span>}
      </span>
      <span className="study-info">
        <strong>{study.type}</strong>
        <small>{fmtDate(study.date)}{study.tooth ? ` · pieza ${study.tooth}` : ''}</small>
        {study.note && <small className="study-note">{study.note}</small>}
      </span>
    </button>
  );
}

function Viewer({ study, onClose, onDelete }) {
  const url = useFileUrl(study);
  const [zoom, setZoom] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <Modal title={`${study.type} · ${fmtDate(study.date)}`} onClose={onClose} width={1100}
      footer={<>
        {confirm
          ? <span className="row"><span className="small">¿Borrar este estudio?</span><button className="btn btn-danger btn-sm" onClick={onDelete}>Sí, borrar</button><button className="btn btn-sm" onClick={() => setConfirm(false)}>No</button></span>
          : <button className="btn btn-ghost-danger" onClick={() => setConfirm(true)}><Icon name="trash" size={14} /> Borrar</button>}
        <div className="spacer" />
        {isImage(study) && <button className="btn" onClick={() => setZoom(!zoom)}>{zoom ? 'Ajustar a la pantalla' : 'Ver en tamaño real'}</button>}
        {url && <a className="btn" href={url} target="_blank" rel="noopener">Abrir en otra pestaña</a>}
        {url && <a className="btn btn-primary" href={url} download={study.name}>Descargar</a>}
      </>}>
      <div className={`viewer ${zoom ? 'zoom' : ''}`}>
        {!url && <p className="muted">Cargando…</p>}
        {url && isImage(study) && <img src={url} alt={study.type} onClick={() => setZoom(!zoom)} />}
        {url && isPdf(study) && <iframe src={url} title={study.name} />}
        {url && !isImage(study) && !isPdf(study) && <p className="muted">Este tipo de archivo no se puede mostrar acá. Usá «Descargar».</p>}
      </div>
      <p className="muted small">{study.name} · {kb(study.size || 0)}{study.by ? ` · subido por ${study.by}` : ''}{study.note ? ` · ${study.note}` : ''}</p>
    </Modal>
  );
}

function UploadModal({ files, onClose, patient }) {
  const { dispatch, me } = useStore();
  const store = useFiles();
  const [items, setItems] = useState(() => files.map((f) => ({ file: f, type: guessType(f.name, f.type), date: todayISO(), tooth: '', note: '' })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (i, k, v) => setItems(items.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const save = async () => {
    setBusy(true); setError('');
    try {
      for (const it of items) {
        const fileKey = await store.put(uid(), it.file, patient.id);
        dispatch({ type: 'ADD_STUDY', patientId: patient.id, study: {
          id: uid(), type: it.type, date: it.date, tooth: it.tooth || null, note: it.note.trim(), name: it.file.name, mime: it.file.type || 'application/octet-stream', size: it.file.size, fileKey, by: me.name,
        } });
      }
      onClose();
    } catch {
      setBusy(false);
      setError(store === null ? '' : 'No se pudo guardar el archivo. Revisá la conexión o probá con uno más liviano.');
    }
  };
  return (
    <Modal title={items.length > 1 ? `Subir ${items.length} estudios` : 'Subir estudio'} onClose={onClose} width={620}
      footer={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Guardando…' : 'Guardar en la ficha'}</button></>}>
      <div className="form">
        {items.map((it, i) => (
          <fieldset key={i} className="fieldset">
            <legend>{it.file.name} · {kb(it.file.size)}</legend>
            <div className="form-grid">
              <label>Tipo<select value={it.type} onChange={(e) => set(i, 'type', e.target.value)}>{STUDY_TYPES.map(([t]) => <option key={t}>{t}</option>)}</select></label>
              <label>Fecha del estudio<input type="date" value={it.date} max={todayISO()} onChange={(e) => set(i, 'date', e.target.value)} /></label>
              <label>Pieza (opcional)<input inputMode="numeric" value={it.tooth} onChange={(e) => set(i, 'tooth', e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="Ej.: 46" /></label>
              <label>Nota (opcional)<input value={it.note} onChange={(e) => set(i, 'note', e.target.value)} placeholder="Ej.: control post tratamiento" /></label>
            </div>
          </fieldset>
        ))}
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}

export default function Studies({ patient }) {
  const { dispatch } = useStore();
  const store = useFiles();
  const input = useRef(null);
  const [group, setGroup] = useState('all');
  const [open, setOpen] = useState(null);
  const [pending, setPending] = useState(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');
  const studies = [...(patient.studies || [])].sort((a, b) => b.date.localeCompare(a.date));
  const shown = studies.filter((s) => group === 'all' || groupOf(s.type) === group);
  const count = (g) => studies.filter((s) => groupOf(s.type) === g).length;

  const pick = (list) => {
    const files = [...list];
    const big = files.find((f) => f.size > MAX_MB * 1e6);
    if (big) return setError(`«${big.name}» pesa más de ${MAX_MB} MB.`);
    setError('');
    if (files.length) setPending(files);
  };
  const remove = async (s) => {
    dispatch({ type: 'REMOVE_STUDY', patientId: patient.id, id: s.id });
    if (s.fileKey) Promise.resolve(store.del(s.fileKey)).catch(() => {});
    setOpen(null);
  };

  return (
    <section className={`card card-pad studies ${drag ? 'drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files); }}>
      <div className="card-head">
        <h3><Icon name="folder" size={16} /> Estudios</h3>
        <span className="muted small">{studies.length} {studies.length === 1 ? 'archivo' : 'archivos'}</span>
        <div className="spacer" />
        <button className="btn btn-dark" onClick={() => input.current?.click()}><Icon name="upload" size={14} /> Subir estudio</button>
        <input ref={input} type="file" multiple hidden accept="image/*,application/pdf,.dcm" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      </div>
      <div className="seg study-tabs">
        {GROUPS.map(([g, l]) => <button key={g} className={group === g ? 'active' : ''} onClick={() => setGroup(g)}>{l}{g !== 'all' && count(g) > 0 && <span className="count">{count(g)}</span>}</button>)}
      </div>
      {shown.length === 0 ? (
        <button type="button" className="study-empty" onClick={() => input.current?.click()}>
          <Icon name="upload" size={22} />
          <span>{studies.length ? 'No hay estudios de este tipo.' : 'Todavía no hay estudios.'} Arrastrá acá radiografías, fotos o PDF, o tocá para elegirlos.</span>
        </button>
      ) : (
        <div className="study-grid">{shown.map((s) => <Thumb key={s.id} study={s} onOpen={() => setOpen(s)} />)}</div>
      )}
      {error && <p className="error">{error}</p>}
      <p className="muted small">Imágenes (JPG, PNG) y PDF de hasta {MAX_MB} MB. Solo los ven los profesionales.</p>
      {open && <Viewer study={open} onClose={() => setOpen(null)} onDelete={() => remove(open)} />}
      {pending && <UploadModal files={pending} patient={patient} onClose={() => setPending(null)} />}
    </section>
  );
}
