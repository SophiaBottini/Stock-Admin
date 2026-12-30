# Percha (proyecto de Vercel aparte)

Publica el sistema para locales de ropa. El código vive en `stockropa/frontend` (pantallas) y `stockropa/backend` (servidor).
Esta carpeta solo tiene la configuración para que Vercel compile las pantallas.

- **Pantallas (Vercel):** proyecto nuevo con **Root Directory** `percha` y la variable `VITE_API_URL` con la dirección del servidor terminada en `/api`.
- **Servidor (Railway):** proyecto con la carpeta `stockropa/backend` (ya tiene `railway.json`) y las variables `DATABASE_URL`, `JWT_SECRET` y `FRONTEND_URL` (la dirección de las pantallas).
