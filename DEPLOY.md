# Cómo se publica cada producto

Cada producto es un proyecto aparte en Vercel, todos desde este mismo repositorio. Así cada uno tiene su dirección, sus variables y sus publicaciones, y un cambio en uno no toca a los otros.

| Producto | Proyecto en Vercel | Root Directory | Variables | Dirección sugerida |
|---|---|---|---|---|
| Web de Cardo (con demos y manual) | `cardo-web` | `web` | — | `cardo-software.vercel.app` |
| Alivia (sistema de clínicas y consultorios) | `alivia-app` | `clinica` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (y `VITE_SIGNUP=0` si las altas las hacés solo vos) | `alivia-app.vercel.app` |
| Alivia Perio (periodontograma por voz) | `alivia-perio` | `perio` | — | `alivia-perio.vercel.app` |
| Percha (locales de ropa) | `percha` | `percha` | `VITE_API_URL` | `percha.vercel.app` |

Para cada uno: en Vercel, **Add New → Project**, elegí el repo **Stock-Admin**, poné el **Root Directory** de la tabla, cargá las variables y tocá **Deploy**. La configuración de cada carpeta (`vercel.json`) ya está en el repo.

## Paso a paso para pasar del proyecto actual

Hoy hay un solo proyecto (`stock-admin`) con Root Directory `stockropa/frontend`, que copia la web. Para dejarlo ordenado:

1. En `stock-admin` → **Settings → Build and Deployment → Root Directory**, cambiá `stockropa/frontend` por **`web`** y volvé a publicar. Si querés, renombralo a `cardo-web` en **Settings → General**.
2. Creá `alivia-app` (Root Directory `clinica`) con las claves de Supabase.
3. Creá `alivia-perio` (Root Directory `perio`).
4. Percha, cuando su servidor esté en Railway: creá `percha` (Root Directory `percha`) con `VITE_API_URL`. Ver `percha/README.md`.
5. Pasame las direcciones de Alivia y Alivia Perio y las cargo en la web (`web/config.js`).

## Servidor y base de datos de Alivia (Supabase)

Un solo proyecto de Supabase atiende a todos los consultorios: cada uno ve solo sus datos (lo controla la base, no la pantalla). Escala agregando clientes, sin un servidor por cliente.

1. Proyecto en Supabase, región São Paulo, plan Pro antes de cargar pacientes reales (copias de seguridad diarias).
2. **SQL Editor:** pegá `clinica/supabase/todo-en-uno.sql` y tocá **Run**.
3. **Edge Functions:** creá `crear-usuario` y `alta-cliente` pegando cada `index.ts` de `clinica/supabase/functions/`.
4. **Tu usuario de Cardo:** registrate en Alivia con tu mail y después, en el SQL Editor:
   ```sql
   insert into public.platform_admins select id from auth.users where email = 'TU-MAIL';
   ```
   Con eso entrás al panel en `/admin` de la dirección de Alivia.

## Planes

| Plan | Incluye |
|---|---|
| Prueba gratis | 14 días con todo (se activa sola cuando un consultorio se registra) |
| Esencial | Agenda, pacientes, ficha, odontograma, estudios, equipo con usuario por persona |
| Profesional | Esencial + recordatorios por WhatsApp, periodontograma y nomenclador/liquidación |
| Premium (full servicios) | Profesional + bot de turnos y soporte prioritario |

Desde `/admin` das de alta clientes (con usuario y contraseña inicial), les cambiás el plan y la fecha, y extendés pruebas. Cuando vence la fecha, el consultorio sigue viendo sus datos pero no puede cargar ni cambiar nada hasta que renueve.

## Pruebas automáticas

En cada cambio subido, GitHub corre `.github/workflows/ci.yml`:
- **Alivia:** pruebas de planes, alta de clientes, periodontograma y bot (`npm test` en `clinica/`), y compila el sistema y Alivia Perio.
- **Base de datos:** arma la base completa con `todo-en-uno.sql` y corre `clinica/supabase/tests/planes.test.sql`.
- **Percha:** compila las pantallas.

Si algo falla, el cambio aparece con una cruz roja en GitHub y no conviene publicarlo.
