# Web de la empresa

Página para vender los sistemas (Alivia para clínicas y Percha para locales de ropa). Es HTML, CSS y JavaScript sin compilar.

## Antes de publicar
1. **Nombre:** "Cardo Software" es provisorio. Reemplazalo en `index.html`, `privacidad.html` y `favicon.svg` (buscar "Cardo"). Antes, fijate en el INPI que el nombre esté libre.
2. **Contacto:** completá `config.js` con tu WhatsApp de ventas y tu mail. Sin eso, el formulario le muestra al visitante un texto para copiar.
3. **Demos:** si publicaste la demo de Alivia (por ejemplo `https://tu-app.vercel.app/demo`), poné el enlace en `config.js` y aparece el botón "Probar la demo".
4. **Precios:** revisá los de la sección `#precios` en `index.html`.
5. **Privacidad:** completá los datos entre corchetes en `privacidad.html`. Meta pide esta página para aprobar la cuenta de WhatsApp Business.

## Publicar en Vercel
Importá el repositorio y elegí `web` como *Root Directory* (sin comando de build). Después conectá tu dominio (por ejemplo `tuempresa.com.ar`, que se registra en NIC Argentina) desde *Settings → Domains*.

## Probar en tu computadora
```bash
cd web && npx serve .
```

## Demos y manual

- `demo/clinica/` y `demo/odontologia/`: demos de Alivia, generadas desde `clinica/` con
  `VITE_SHARE=1 VITE_SHARE_START=/odonto npx vite build --base ./ --outDir ../web/demo/odontologia`
  (y `VITE_SHARE_START=/demo` con `--outDir ../web/demo/clinica`, `VITE_SHARE_START=/perio` con `--outDir ../web/demo/perio`, y `VITE_CLINIC=dreyer` con `--outDir ../web/demo/dreyer`). Volvé a generarlas cuando cambie la app; la compilación borra las etiquetas `robots` y `claude:search` de cada `index.html`, así que hay que volver a ponerlas.
- `manual/odontologia.html`: manual de usuario para consultorios odontológicos. Se puede imprimir o guardar como PDF desde el navegador.

## Publicación
Es un proyecto de Vercel aparte con **Root Directory** `web` (configuración en `web/vercel.json`). Ver `DEPLOY.md` en la raíz para los demás productos.
