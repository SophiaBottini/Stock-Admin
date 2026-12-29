import { useState } from 'react';
import { Link } from 'react-router-dom';
import { isConfigured } from '../lib/supabase.js';
import Icon, { Logo } from '../components/Icon.jsx';
import { CONTACT, PRICING } from '../config.js';
import { money } from '../store.jsx';
import './landing.css';

const FEATURES = [
  { icon: 'sofa', title: 'Sala de espera ordenada', text: 'Cada paciente que llega recibe un número. El médico toca "Llamar al siguiente" y la recepción sabe quién espera y hace cuánto.' },
  { icon: 'calendar', title: 'Todos los médicos en una pantalla', text: 'La agenda del día de cada profesional, lado a lado, con la hora actual marcada. Se ve de un vistazo quién va atrasado.' },
  { icon: 'chat', title: 'Recordatorios por WhatsApp incluidos', text: 'Menos turnos vacíos sin pagar un adicional por mensaje. En otros sistemas este servicio se cobra aparte.' },
  { icon: 'record', title: 'Historia clínica clara', text: 'Signos vitales, evolución de estudios, medicación, alergias destacadas y una nota que se guarda sola.' },
  { icon: 'receipt', title: 'Cierre del día por obra social', text: 'Qué factura cada obra social y qué cobró la caja, separado y listo para liquidar.' },
  { icon: 'usercheck', title: 'Recepción sin costo extra', text: 'Se paga por consultorio. Secretarias y recepcionistas usan el sistema sin sumar licencias.' },
];

const STEPS = [
  ['Ves la demo', 'Te la mostramos en 15 minutos, en tu clínica o por videollamada. También podés probarla sola ahora mismo.'],
  ['Reservás tu lugar', `Quedás entre las ${PRICING.founderSpots} clínicas fundadoras, con 20 % de descuento durante los primeros 3 meses. No pagás nada hasta que empieces a usarlo.`],
  ['Lo instalamos con vos', 'Cargamos tus profesionales y pacientes, capacitamos a la recepción y ajustamos el sistema a cómo trabaja tu clínica.'],
];

const FAQ = [
  ['¿Ya puedo usarlo con pacientes reales?', 'Todavía no. La demo muestra cómo funciona con datos de ejemplo. Antes de cargar pacientes reales sumamos servidor seguro, copias de seguridad, inicio de sesión por rol y receta electrónica a través de una plataforma aprobada por el Ministerio de Salud. Las clínicas fundadoras son las primeras en usarlo.'],
  ['¿La receta electrónica va a ser válida?', 'Sí: se va a emitir desde una plataforma inscripta en el ReNaPDiS, como exige la normativa. Hasta que eso esté funcionando, no la ofrecemos.'],
  ['¿Cómo se cuidan los datos de los pacientes?', 'Datos cifrados, copias de seguridad diarias y registro de quién abrió cada historia, de acuerdo con la Ley 25.326 de protección de datos personales.'],
  ['¿Hay permanencia?', 'No. Podés irte cuando quieras y llevarte tus datos.'],
  ['¿Ya uso otro sistema, me sirve?', 'Alivia está pensado para la recepción de clínicas de 3 a 15 profesionales. Si tu sistema actual te resuelve la agenda de cada médico pero no la sala de espera, mirá la demo y comparalo.'],
];

function FounderForm() {
  const [f, setF] = useState({ name: '', clinic: '', city: '', pros: '3 a 5', phone: '' });
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const message = `Hola, quiero ser clínica fundadora de Alivia.
Nombre: ${f.name}
Clínica: ${f.clinic}
Ciudad: ${f.city}
Profesionales: ${f.pros}
Teléfono: ${f.phone}`;

  const submit = (e) => {
    e.preventDefault();
    if (!f.name.trim() || !f.clinic.trim() || !f.phone.trim()) return setDone({ error: 'Completá nombre, clínica y teléfono.' });
    if (CONTACT.whatsapp) {
      setDone({ url: `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(message)}` });
    } else {
      setDone({ text: message });
    }
  };

  if (done?.url) {
    return (
      <div className="lp-done">
        <h3>¡Último paso!</h3>
        <p>Abrí WhatsApp para mandarnos tus datos y coordinamos la demo.</p>
        <a className="lp-btn lp-btn-primary" href={done.url}>Abrir WhatsApp <Icon name="arrowright" size={16} /></a>
      </div>
    );
  }
  if (done?.text) {
    return (
      <div className="lp-done">
        <h3>Mandanos estos datos</h3>
        <p>Copiá el texto y envialo{CONTACT.email ? <> a <strong>{CONTACT.email}</strong></> : ' por mensaje'}.</p>
        <pre>{done.text}</pre>
        <button className="lp-btn" onClick={() => setDone(null)}>Volver al formulario</button>
      </div>
    );
  }

  return (
    <form className="lp-form" onSubmit={submit}>
      <label>Tu nombre<input id="f-name" value={f.name} onChange={set('name')} autoComplete="name" /></label>
      <label>Clínica o centro médico<input id="f-clinic" value={f.clinic} onChange={set('clinic')} autoComplete="organization" /></label>
      <div className="lp-form-row">
        <label>Ciudad<input id="f-city" value={f.city} onChange={set('city')} /></label>
        <label>Profesionales
          <select id="f-pros" value={f.pros} onChange={set('pros')}>
            {['1 o 2', '3 a 5', '6 a 10', '11 a 15', 'Más de 15'].map((o) => <option key={o}>{o}</option>)}
          </select>
        </label>
      </div>
      <label>WhatsApp o teléfono<input id="f-phone" value={f.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" /></label>
      {done?.error && <p className="lp-error">{done.error}</p>}
      <button className="lp-btn lp-btn-primary" type="submit">Quiero ser fundador</button>
      <p className="lp-fine">Sin tarjeta y sin compromiso. Te contactamos para coordinar la demo.</p>
    </form>
  );
}

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-inner">
          <span className="lp-brand"><Logo size={30} /> Alivia</span>
          <nav>
            <a href="#funciones">Funciones</a>
            <a href="#precio">Precio</a>
            <a href="#preguntas">Preguntas</a>
            {isConfigured && <Link to="/ingresar" className="lp-login">Ingresar</Link>}
            <Link to="/demo" className="lp-btn lp-btn-sm">Ver demo</Link>
          </nav>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-wrap lp-hero-grid">
          <div className="lp-hero-text">
            <span className="lp-tag">Para clínicas y centros médicos de 3 a 15 profesionales</span>
            <h1>La recepción de tu clínica, en orden y a la vista</h1>
            <p className="lp-lede">Agenda de todos los médicos, sala de espera con números, historia clínica y recordatorios por WhatsApp en un solo sistema.</p>
            <div className="lp-cta">
              <a href="#fundadores" className="lp-btn lp-btn-primary">Quiero ser fundador</a>
              <Link to="/demo" className="lp-btn">Probar la demo <Icon name="arrowright" size={16} /></Link>
            </div>
            <p className="lp-fine">{PRICING.founderSpots} lugares para clínicas fundadoras, con 20 % de descuento durante un año.</p>
          </div>
          <Link to="/demo" className="lp-shot" aria-label="Abrir la demo">
            <img src={`${import.meta.env.BASE_URL}demo-hoy.png`} alt="Pantalla Hoy de Alivia: métricas del día, agenda de tres médicos y sala de espera" width="1440" height="900" />
          </Link>
        </div>
      </section>

      <section className="lp-band" id="funciones">
        <div className="lp-wrap">
          <h2>Lo que pasa en la recepción, resuelto en una pantalla</h2>
          <div className="lp-features">
            {FEATURES.map((x) => (
              <article key={x.title}>
                <span className="lp-ficon"><Icon name={x.icon} size={20} /></span>
                <h3>{x.title}</h3>
                <p>{x.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-band lp-alt">
        <div className="lp-wrap lp-split">
          <div>
            <h2>Y la consulta, con todo a mano</h2>
            <p>Al abrir un paciente, el médico ve primero lo importante: alergias, diagnósticos, medicación y cómo vienen sus estudios. La nota de la consulta se guarda sola y la receta avisa si choca con una alergia.</p>
            <Link to="/demo/pacientes/p1" className="lp-btn">Ver una historia clínica <Icon name="arrowright" size={16} /></Link>
          </div>
          <Link to="/demo/pacientes/p1" className="lp-shot lp-shot-flat" aria-label="Abrir la historia clínica de ejemplo">
            <img src={`${import.meta.env.BASE_URL}demo-historia.png`} alt="Historia clínica en Alivia con signos vitales, evolución de HbA1c, laboratorio y nota de consulta" width="1440" height="900" loading="lazy" />
          </Link>
        </div>
      </section>

      <section className="lp-band" id="precio">
        <div className="lp-wrap">
          <h2>Un abono por consultorio, con WhatsApp adentro</h2>
          <div className="lp-prices">
            <div className="lp-price lp-price-main">
              <span className="lp-tag">Consultorio · hasta 2 profesionales</span>
              <div className="lp-amount">{money(PRICING.consultorio)}</div>
              <p>+ IVA por mes · fundadores: {money(PRICING.consultorio * (1 - PRICING.founderDiscount))} los primeros 3 meses</p>
              <ul>
                <li><Icon name="check" size={16} /> Instalación y carga de pacientes sin cargo</li>
                <li><Icon name="check" size={16} /> Recepción y secretarias sin costo</li>
                <li><Icon name="check" size={16} /> Recordatorios por WhatsApp incluidos</li>
                <li><Icon name="check" size={16} /> Influís en lo que construimos</li>
              </ul>
              <a href="#fundadores" className="lp-btn lp-btn-primary">Reservar mi lugar</a>
            </div>
            <div className="lp-price">
              <span className="lp-tag lp-tag-soft">Clínica · de 3 a 6 profesionales</span>
              <div className="lp-amount">{money(PRICING.clinica)}</div>
              <p>+ IVA por mes · fundadores: {money(PRICING.clinica * (1 - PRICING.founderDiscount))} los primeros 3 meses</p>
              <p className="lp-example">Con 7 profesionales o más, te armamos una propuesta a medida.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-band lp-alt" id="fundadores">
        <div className="lp-wrap lp-split lp-split-top">
          <div>
            <h2>Cómo ser clínica fundadora</h2>
            <ol className="lp-steps">
              {STEPS.map(([t, d]) => <li key={t}><strong>{t}</strong><span>{d}</span></li>)}
            </ol>
          </div>
          <div className="lp-card"><FounderForm /></div>
        </div>
      </section>

      <section className="lp-band" id="preguntas">
        <div className="lp-wrap lp-narrow">
          <h2>Preguntas frecuentes</h2>
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="lp-footer">
        <div className="lp-wrap lp-nav-inner">
          <span className="lp-brand"><Logo size={24} /> Alivia</span>
          <span>{CONTACT.email || 'Gestión para clínicas'}</span>
        </div>
      </footer>
    </div>
  );
}
