# Alivia — Software de gestión para clínicas y consultorios

Demo funcional (frontend) de un sistema para clínicas: agenda por profesional, sala de espera con números, historia clínica, recetas, laboratorio, facturación por obra social y reportes.

> "Alivia" es un nombre provisorio. Cambiarlo en `index.html`, `src/components/Layout.jsx` y el logo en `src/components/Icon.jsx`.

## Direcciones
- `/odonto` — demo para consultorio odontológico (odontograma, plan de tratamiento y selector «Ver como profesional / recepción»).
- `/` — en el sistema publicado (`VITE_PORTAL=1`, como en `vercel.json`) lleva al ingreso; en desarrollo muestra una página de presentación.
- `/demo` — el sistema de demostración (datos de ejemplo guardados en el navegador).
- `/perio` — **Alivia Perio**: periodontograma por voz como herramienta suelta (sin cuenta; los datos quedan en el navegador). En la app, el mismo periodontograma está en la ficha odontológica, pestaña «Periodontograma», y se guarda en la nube con `perio.sql`.
- `/ingresar`, `/registro`, `/recuperar` — inicio de sesión de la app real.
- `/bienvenida` — alta de la clínica la primera vez que alguien entra.
- `/app` — la app real, conectada al servidor. Incluye **Equipo** para sumar profesionales y crear usuarios con contraseña.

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

| | Profesional | Recepción | Administración |
|---|---|---|---|
| Agenda, turnos, llegadas, pacientes (contacto, DNI, cobertura y afiliado) | ✔ | ✔ | ✔ |
| Token de la prepaga al registrar la llegada, nomenclador y liquidación | ✔ | ✔ | ✔ |
| Historia clínica, evoluciones, odontograma, plan de tratamiento, estudios, recetas | ✔ | — | — |
| Equipo: crear usuarios y cambiar contraseñas (si tiene "administra el equipo") | ✔ | ✔ | ✔ |

Cada vez que alguien abre o modifica una historia clínica queda registrado en `audit_log` (quién, cuándo y qué), y ese registro no se puede borrar desde la app. Los estudios (panorámicas, radiografías, PDF) se guardan en un espacio privado de archivos: solo los profesionales de esa clínica los pueden abrir.

### Puesta en marcha (una sola vez)
El sistema es un **proyecto aparte de la web de la empresa**: tiene su propia dirección (por ejemplo `https://alivia-app.vercel.app`). Es uno solo para todos los clientes: **cada consultorio tiene su propio espacio**, separado de los demás, y lo crea quien lo administra.

1. Creá un proyecto en [supabase.com](https://supabase.com). Elegí la región **São Paulo** (la más cercana a Argentina) y guardá la contraseña de la base.
2. En **SQL Editor → New query**, pegá **todo** el contenido de `supabase/todo-en-uno.sql` y tocá **Run**. Es la base completa en un solo paso (junta, en orden, `schema.sql`, `recordatorios.sql`, `bot.sql`, `importacion.sql`, `odontologia.sql`, `perio.sql` y `planes.sql`). Ejecutalo una sola vez, en un proyecto nuevo. Si cambiás alguno de esos archivos, volvé a armarlo.
3. En **Edge Functions → Deploy a new function → Via editor**, creá una función llamada **`crear-usuario`** y pegá el contenido de `supabase/functions/crear-usuario/index.ts`. Es la que deja crear usuarios con contraseña desde **Equipo**. Creá también **`alta-cliente`** con `supabase/functions/alta-cliente/index.ts`: es la que usa tu panel de Cardo para dar de alta clientes.
4. En **Vercel → Add New → Project**, importá este mismo repositorio otra vez y en **Root Directory** elegí **`clinica`** (la configuración ya está en `clinica/vercel.json`). En **Environment Variables** cargá `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` (Supabase, **Project Settings → API**) y tocá **Deploy**. Ponele un nombre como `alivia-app`.
5. En Supabase, **Authentication → URL Configuration**:
   - *Site URL*: la dirección del paso 4, por ejemplo `https://alivia-app.vercel.app`
   - *Redirect URLs*: `https://alivia-app.vercel.app/bienvenida` y `https://alivia-app.vercel.app/nueva-clave`
6. En **Authentication → Providers → Email**, dejá la confirmación por mail activada y la contraseña mínima en 8 caracteres. Para mandar mails desde tu dominio, configurá un SMTP propio en **Authentication → Emails**.
7. **Tu acceso al panel de Cardo:** registrate en la dirección del sistema con tu mail y, en el SQL Editor, corré `insert into public.platform_admins select id from auth.users where email = 'TU-MAIL';`. Desde ahí entrás a `/admin`.
8. En la web de la empresa, poné esa dirección en `web/config.js` (`app: 'https://alivia-app.vercel.app'`) para que aparezca el botón **Ingresar**.

**Cómo arranca cada consultorio:** quien lo administra entra a la dirección del sistema, toca **Creá el espacio de tu consultorio**, confirma su mail y carga el nombre y el tipo (odontología o clínica médica). Desde **Equipo** agrega a los profesionales de la agenda y crea un usuario con contraseña inicial para cada persona; en su primer ingreso, cada una elige su propia contraseña. Si preferís dar de alta vos a cada cliente, cargá `VITE_SIGNUP=0` en Vercel: se oculta ese botón y la dirección `/registro` queda solo para vos.

### Planes y panel de Cardo (`/admin`)
Cada consultorio tiene un plan y una fecha hasta la que está activo (`supabase/planes.sql`):
- **Prueba gratis:** 14 días con todo; empieza sola cuando el consultorio se registra.
- **Esencial:** agenda, pacientes, ficha, odontograma, estudios y equipo.
- **Profesional:** Esencial + recordatorios por WhatsApp, periodontograma y nomenclador/liquidación.
- **Premium (full servicios):** Profesional + bot de turnos y soporte prioritario.

Lo que el plan no incluye aparece con candado y una pantalla que dice desde qué plan viene. Lo frena la base de datos, no solo la pantalla. Vencida la fecha, el consultorio ve sus datos pero no puede cargar ni cambiar nada, y arriba aparece el aviso para renovar. Durante la prueba, un aviso cuenta los días que quedan.

En `/admin` (solo para usuarios de `platform_admins`) das de alta clientes con usuario y contraseña inicial y el plan elegido, cambiás plan y fecha, extendés pruebas (+14 días, +1 mes) y ves cuántos usuarios y pacientes tiene cada uno. La regla de qué incluye cada plan está en `planes.sql` (`plan_features`) y en `src/lib/plans.js`; una prueba controla que coincidan.

### Pruebas
- `npm test`: planes, alta de clientes, periodontograma y bot (sin servidor).
- `supabase/tests/planes.test.sql`: planes y permisos en la base (`psql -f`, sobre una base con `todo-en-uno.sql`).
- `supabase/test-security.mjs`: seguridad entre clínicas contra un proyecto de prueba de Supabase.
GitHub corre las dos primeras en cada cambio (`.github/workflows/ci.yml`).

### Antes de cargar pacientes reales
- Pasá el proyecto de Supabase al plan **Pro**: el gratuito se pausa si no se usa y no tiene copias de seguridad diarias.
- Probá las reglas de seguridad contra un proyecto **de prueba** (no el real): `SUPABASE_URL=... SUPABASE_ANON_KEY=... node supabase/test-security.mjs`. Necesita la confirmación de mail desactivada en ese proyecto de prueba.
- Inscribí la base de datos de pacientes ante la AAIP (Ley 25.326) y firmá con cada clínica un acuerdo de tratamiento de datos.

## Recordatorios por WhatsApp

Pantalla **Recordatorios** (`/app/recordatorios`): turnos de mañana (o del día que elijas) con el estado de cada aviso y la respuesta del paciente. Los turnos de otros días se dan desde «Nuevo turno», eligiendo la fecha.

- **Manual (funciona ya, sin trámites):** el botón *WhatsApp* abre WhatsApp con el mensaje armado para el celular del paciente. Recepción lo manda desde el WhatsApp de la clínica y lo marca como enviado. También se puede marcar *Confirmó* / *Canceló* si avisan por teléfono.
- **Automático:** Alivia manda una plantilla aprobada por Meta X horas antes del turno (se configura por clínica), con botones *Confirmo* / *No puedo ir*. Si el paciente cancela, el turno se libera en la agenda. Si escribe *BAJA*, no recibe más mensajes.

### Activar el envío automático (una vez, para todas las clínicas)
1. Ejecutá `supabase/recordatorios.sql` en el SQL Editor (después de `schema.sql`).
2. En [Meta for Developers](https://developers.facebook.com) creá una app de tipo *Business*, agregá **WhatsApp** y registrá un número propio de Alivia (no puede estar usándose en la app de WhatsApp). Verificá la empresa en el Business Manager.
3. En WhatsApp Manager creá la plantilla **`recordatorio_turno`**, categoría **Utilidad**, idioma **Español (ARG)**:
   - Cuerpo: `Hola {{1}}, te recordamos tu turno en {{2}} el {{3}} a las {{4}} con {{5}}. ¿Nos confirmás si venís?`
   - Pie: `Respondé BAJA para no recibir más recordatorios.`
   - Botones de respuesta rápida: `Sí, confirmo` y `No puedo ir`.
4. Publicá las funciones con la [CLI de Supabase](https://supabase.com/docs/guides/cli) desde la carpeta `clinica`:
   ```bash
   supabase link --project-ref TU-PROYECTO
   supabase secrets set CRON_SECRET=una-clave-larga WHATSAPP_TOKEN=... WHATSAPP_PHONE_ID=... \
     WHATSAPP_APP_SECRET=... WHATSAPP_VERIFY_TOKEN=otra-clave-larga
   supabase functions deploy enviar-recordatorios
   supabase functions deploy whatsapp-webhook
   ```
   El token tiene que ser de un *usuario del sistema* (no vence), con permiso `whatsapp_business_messaging`.
5. En la app de Meta → WhatsApp → Configuración, poné como webhook `https://TU-PROYECTO.supabase.co/functions/v1/whatsapp-webhook` con tu `WHATSAPP_VERIFY_TOKEN` y suscribite a `messages`.
6. Programá el envío cada 15 minutos con el bloque `cron.schedule` que está al final de `supabase/recordatorios.sql`.
7. Cada clínica activa el envío automático en Recordatorios → Configurar.

**Costo:** Meta cobra cada recordatorio entregado en Argentina como mensaje de *utilidad*: USD 0,026 (tarifa vigente desde octubre de 2026). Una clínica con 5 profesionales y unos 400 turnos por semana son unos 1.700 mensajes por mes, cerca de USD 45. Conviene incluir un cupo en el abono (por ejemplo 300 recordatorios por profesional) y cobrar aparte el excedente.

## Pendiente para venderlo como producto
1. ~~Servidor y base de datos con varias clínicas~~ ✔
2. ~~Inicio de sesión con roles (médico, recepción, administración)~~ ✔
3. ~~Recordatorios de turno por WhatsApp~~ ✔ (falta: turnos online para pacientes).
4. Receta electrónica válida según la normativa vigente y facturación electrónica (AFIP/ARCA).
5. Seguridad de datos de salud: cifrado, copias de seguridad, registro de accesos y cumplimiento de la Ley 25.326 de datos personales.
