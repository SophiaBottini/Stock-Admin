import { useStore } from '../store.jsx';
import Icon from './Icon.jsx';
import { FEATURE_LABEL, FEATURE_PLAN, PLAN_LABEL, hasFeature } from '../lib/plans.js';
import { CONTACT } from '../config.js';

// Muestra la pantalla si el plan de la clínica la incluye; si no, cuenta desde qué plan viene
export function useFeature(feature) {
  const { state } = useStore();
  return hasFeature(state.clinic?.planStatus, feature);
}

export function Upsell({ feature, compact = false }) {
  const { state } = useStore();
  const st = state.clinic?.planStatus;
  const need = PLAN_LABEL[FEATURE_PLAN[feature]];
  const text = `Hola! Quiero sumar ${FEATURE_LABEL[feature]?.toLowerCase()} a ${state.clinic?.name || 'mi consultorio'}.`;
  const wa = CONTACT.whatsapp ? `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(text)}` : null;
  return (
    <div className={`card upsell ${compact ? 'upsell-compact' : ''}`}>
      <span className="upsell-icon"><Icon name="lock" /></span>
      <div>
        <h3>{st && !st.active ? 'La suscripción venció' : `${FEATURE_LABEL[feature]} ${feature === 'perio' ? 'está incluido' : 'están incluidos'} desde el plan ${need}`}</h3>
        <p className="muted">{st && !st.active
          ? 'Tus datos siguen guardados y los podés ver. Para volver a cargar y usar todas las funciones, renová la suscripción.'
          : `Tu plan actual es ${st?.label || ''}. Pasate a ${need} y se activa en el momento, sin perder nada de lo cargado.`}</p>
        {wa && <a className="btn btn-primary" href={wa} target="_blank" rel="noreferrer">{st && !st.active ? 'Renovar' : `Quiero el plan ${need}`}</a>}
      </div>
    </div>
  );
}

export default function PlanGate({ feature, children }) {
  return useFeature(feature) ? children : <div className="page"><Upsell feature={feature} /></div>;
}
