# Alivia — Software de gestión para clínicas y consultorios

Demo funcional (frontend) de un sistema para clínicas: agenda por profesional, sala de espera con números, historia clínica, recetas, laboratorio, facturación por obra social y reportes.

> "Alivia" es un nombre provisorio. Cambiarlo en `index.html`, `src/components/Layout.jsx` y el logo en `src/components/Icon.jsx`.

## Direcciones
- `/` — página de presentación para captar clínicas fundadoras.
- `/demo` — el sistema de demostración (datos de ejemplo guardados en el navegador).
- `/ingresar`, `/registro`, `/recuperar` — inicio de sesión de la app real.
- `/bienvenida` — alta de la clínica la primera vez que alguien entra.
- `/app` — la app real, conectada al servidor. Incluye **Equipo** para sumar profesionales e invitar usuarios.

Antes de publicar, completá tu WhatsApp y mail en `src/config.js`. Sin WhatsApp, el formulario le muestra al visitante el texto para copiar.
Las capturas de la presentación están en `public/` (`demo-hoy.png`, `demo-historia.png`); si cambia el diseño, volvé a sacarlas.

## Pantallas
- **Hoy**: métricas del día, agenda por médico con la hora actual marcada, y la sala de espera ("Finalizar y llamar al siguiente").
- **Turnos**: agenda completa + tabla filtrable; marcar llegada o ausente.
- **Pacientes** e **Historia clínica**: signos vitales, evolución de HbA1c, laboratorio, medicación, alergias y nota de evolución (SOAP) con autoguardado.
- **Escribir receta**: avisa si el medicamento choca con una alergia; la receta pasa a **Farmacia**.
- **Laboratorio**, **Facturación** (lo que paga la obra social vs. el paciente) y **Reportes**.
- Búsqueda global con ⌘K / Ctrl+K. Funciona en celular.

## Cómo correrlo
```bash
cd clinica
npm install
npm run dev     # http://localhost:5173
```
Para publicarlo en Vercel: importar el repo y elegir `clinica` como *Root Directory*.

## Datos
Por ahora los datos son de demostración (`src/data/seed.js`) y los cambios se guardan en el navegador (localStorage).
El reloj está fijo en 10:24 para que la demo siempre se vea "en pleno día"; para usar la hora real, poner `DEMO_CLOCK = null` en `src/store.jsx`.

## Servidor (Supabase)

La app real guarda todo en Supabase (Postgres + inicio de sesión). Cada clínica ve solo sus datos y cada rol ve solo lo suyo:

| | Médico/a | Recepción | Administración |
|---|---|---|---|
| Agenda, turnos, llegadas, pacientes (datos de contacto) | ✔ | ✔ | ✔ |
| Historia clínica, evoluciones, recetas, laboratorio | ✔ | — | — |
| Equipo (si tiene "administra el equipo") | ✔ | ✔ | ✔ |

Cada vez que alguien abre o modifica una historia clínica queda registrado en `audit_log` (quién, cuándo y qué), y ese registro no se puede borrar desde la app.

### Puesta en marcha (una sola vez)
1. Creá un proyecto en [supabase.com](https://supabase.com). Elegí la región **São Paulo** (la más cercana a Argentina) y guardá la contraseña de la base.
2. En **SQL Editor**, pegá todo `supabase/schema.sql` y ejecutalo.
3. En **Authentication → URL Configuration**:
   - *Site URL*: la dirección de la app (por ejemplo `https://alivia.vercel.app`).
   - *Redirect URLs*: agregá `https://TU-DOMINIO/bienvenida` y `https://TU-DOMINIO/nueva-clave`.
4. En **Authentication → Providers → Email**, dejá activada la confirmación por mail y poné la contraseña mínima en 8 caracteres. Para mandar mails desde tu dominio (y sin el límite de pocos mails por hora del servicio incluido), configurá un SMTP propio en **Authentication → Emails**. Ahí también podés traducir los textos de los mails.
5. En Vercel (o en `.env.local` para probar en tu computadora) cargá `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (ver `.env.example`) y volvé a publicar.
6. Entrá a `/registro`, creá tu usuario y la clínica. Desde **Equipo** cargá a los demás profesionales e invitá a recepción. La persona invitada se registra en `/registro` con ese mismo mail y entra directo a la clínica.

### Antes de cargar pacientes reales
- Pasá el proyecto de Supabase al plan **Pro**: el gratuito se pausa si no se usa y no tiene copias de seguridad diarias.
- Probá las reglas de seguridad contra un proyecto **de prueba** (no el real): `SUPABASE_URL=... SUPABASE_ANON_KEY=... node supabase/test-security.mjs`. Necesita la confirmación de mail desactivada en ese proyecto de prueba.
- Inscribí la base de datos de pacientes ante la AAIP (Ley 25.326) y firmá con cada clínica un acuerdo de tratamiento de datos.

## Pendiente para venderlo como producto
1. ~~Servidor y base de datos con varias clínicas~~ ✔
2. ~~Inicio de sesión con roles (médico, recepción, administración)~~ ✔
3. Recordatorios de turno por WhatsApp y turnos online para pacientes.
4. Receta electrónica válida según la normativa vigente y facturación electrónica (AFIP/ARCA).
5. Seguridad de datos de salud: cifrado, copias de seguridad, registro de accesos y cumplimiento de la Ley 25.326 de datos personales.
