# Alivia Perio · periodontograma por voz con suscripción mensual

Producto para estudiantes de odontología y odontólogos: cada persona se crea su cuenta, empieza gratis y paga una suscripción mensual con Mercado Pago para usar todo.

| Plan | Precio (editable) | Incluye |
|---|---|---|
| Gratis | $0 | Hasta 3 pacientes, un periodontograma por paciente |
| Estudiante | $4.990 / mes | Pacientes ilimitados, historial y evolución, imprimir o PDF |
| Profesional | $12.990 / mes | Estudiante + nombre y matrícula en el PDF + bajar todos los datos |

Los precios, límites y herramientas de cada plan están en la tabla `perio_plans`: se cambian desde Supabase (Table Editor) sin tocar el código. Las suscripciones que ya existen siguen cobrando su monto hasta que la persona cambie de plan.

## Qué hay en esta carpeta

- `vercel.json`: compila el sitio desde `clinica/` con `VITE_APP=perio`.
- `supabase/perio.sql`: la base (planes, cuentas, pacientes, periodontogramas, pagos y permisos).
- `supabase/functions/`: el cobro.
  - `perio-suscribir`: crea la suscripción en Mercado Pago o cambia de plan.
  - `perio-mp-webhook`: recibe los avisos firmados de Mercado Pago y activa, pausa o da de baja el plan.
  - `perio-cancelar`: da de baja la suscripción.
- `supabase/tests/perio.test.sql`: pruebas de la base. Cubren que cada cuenta vea solo lo suyo, los límites y que nadie se dé un plan sin pagar.

Las pantallas están en `clinica/src/perio/`. Sin las claves de Supabase, el sitio queda como la versión sin cuenta (datos en el navegador).

## Puesta en marcha (una sola vez)

### 1. Supabase (proyecto propio, separado del de Alivia)
1. supabase.com → **New project** → nombre `alivia-perio`, región **São Paulo**.
2. **SQL Editor** → pegá `perio/supabase/perio.sql` → **Run**.
3. **Authentication → URL Configuration**:
   - **Site URL:** la dirección del sitio (por ejemplo `https://alivia-perio.vercel.app`).
   - **Redirect URLs:** `https://alivia-perio.vercel.app/app` y `https://alivia-perio.vercel.app/nueva-clave`.
4. **Authentication → Emails**: para muchos usuarios conviene un proveedor de mail propio (SMTP, por ejemplo Resend o Amazon SES). El mail que trae Supabase tiene un límite bajo por hora.
5. **Edge Functions**: creá las tres funciones pegando cada `index.ts`. En `perio-mp-webhook` desactivá **Enforce JWT verification**, porque Mercado Pago no manda sesión.
6. **Edge Functions → Secrets**:
   - `MP_ACCESS_TOKEN`: el Access Token de producción de tu aplicación de Mercado Pago.
   - `MP_WEBHOOK_SECRET`: la clave secreta del webhook (paso 2.3).
   - `SITE_URL`: la dirección del sitio.

### 2. Mercado Pago
1. mercadopago.com.ar/developers → **Tus integraciones** → **Crear aplicación** (producto: Suscripciones).
2. Copiá el **Access Token de producción** a `MP_ACCESS_TOKEN`. Para probar sin plata, primero usá las credenciales y usuarios de prueba.
3. **Webhooks** → URL `https://<proyecto>.supabase.co/functions/v1/perio-mp-webhook`, evento **Planes y suscripciones**. Copiá la **clave secreta** a `MP_WEBHOOK_SECRET`.

### 3. Vercel
Proyecto nuevo con el mismo repo, **Root Directory** `perio`, con estas variables:
- `VITE_SUPABASE_URL`: la URL del proyecto `alivia-perio`.
- `VITE_SUPABASE_ANON_KEY`: su clave **anon** o *publishable*. Nunca la service_role.

## Cómo escala

- **El sitio** son archivos estáticos que Vercel sirve desde su red mundial: no importa cuántas personas lo abran a la vez.
- **Los datos** van en Postgres (Supabase). Cada fila lleva la cuenta con índice, y la base filtra por cuenta en cada consulta, así cada persona lee solo lo suyo aunque haya millones de cuentas.
- **El cobro mensual** lo hace Mercado Pago, sin un proceso propio que haya que mantener prendido. Los avisos se verifican con firma, se consultan contra Mercado Pago y son idempotentes: si llegan repetidos o desordenados, no cambian nada de más.
- **Para crecer:**
  - Plan Pro de Supabase desde el primer cliente que paga (copias diarias, sin pausas).
  - Subir el tamaño de la base a medida que crece (Compute add-ons).
  - Mail propio (SMTP).
  - Vigilar el uso desde el panel de Supabase.

  Un periodontograma completo son unos 16 KB, pero la base lo guarda comprimido en menos de 1 KB (medido). Un millón de periodontogramas ocupan del orden de pocos GB.
