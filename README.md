# MT1000 Santiago 2026 — Sitio público

Sitio estático con dos páginas:

- `index.html`: presentación del torneo y resumen del modo torneo.
- `torneo.html`: marcadores en vivo, resultados por día, orden de juego por cancha y llaves por categoría, tipo de juego y sexo.

## Configuración de la API

La URL de la API pública vive en `.env`:

```env
API_URL_DEV=http://localhost:3002
API_URL_PROD=https://api.example.com
DEV_PORT=5174
```

Después de modificarla ejecuta:

```bash
npm run env
```

Eso genera `js/env.js`. El sitio elige automáticamente la URL de desarrollo en
`localhost` / `127.0.0.1` y la de producción en cualquier otro host. También se
puede forzar una URL puntual con `?api=https://mi-api.cl` (útil para pruebas).

> Antes de publicar, reemplaza `API_URL_PROD` por la URL real. Si queda el
> placeholder `https://api.example.com`, la interfaz mostrará un aviso de
> configuración pendiente.

## Desarrollo

```bash
npm run dev
```

Abre `http://localhost:5174`. El servidor estático no tiene dependencias.

Recuerda agregar el origen del frontend a `CORS_ORIGIN` en el backend:

```env
CORS_ORIGIN=https://torneos.example.com,http://localhost:5174
```

## Producción

```bash
npm run build
```

Se genera `dist/` con el sitio listo para subir a cualquier hosting estático.
No se copian `.env`, `.git`, `scripts/` ni la documentación interna.

En producción, la API debe servirse por HTTPS (igual que el sitio) para evitar
contenido mixto. El dominio exacto del frontend —con o sin `www`, y con su
puerto si aplica— debe estar en `CORS_ORIGIN` del backend.

## Despliegue en Dokploy

El sitio sigue siendo **100% estático en runtime**: no hay Node ni Express
sirviendo la web. Lo que cambió es que el modo torneo necesita un paso de
build para generar `dist/` y `js/env.js`.

Por eso, en Dokploy **no uses el tipo “Static” solo**: ese tipo copia el
contenido del repositorio sin ejecutar `npm run build`. Usa una de estas dos
opciones:

### Opción A — Railpack (recomendada si ya lo estás usando)

Railpack no tiene el campo `Publish Directory` de Nixpacks. Como este proyecto
no usa Vite/Astro/Next, hay que forzarle el modo SPA estático para que use
Caddy y publique `dist/`:

- **Build Type:** `Railpack`
- **Railpack Version:** `0.29.0`
- **Build Command:** `npm run build`
  - También puedes definirlo con `RAILPACK_BUILD_CMD=npm run build`.
- **Variables de build:**
  - `RAILPACK_SPA_OUTPUT_DIR=dist`
  - `API_URL_PROD=https://tu-api-publica-real.cl`
- **Variables de runtime:**
  - `PORT=80`
- **No definas `RAILPACK_START_CMD`** y no agregues un script `start` en
  `package.json`: Railpack desactiva Caddy/SPA si detecta un start command.
- **Dominio:** puerto `80`.

Con eso Railpack ejecuta el build, detecta `dist/` como salida estática y
levanta Caddy en el puerto `80`. En los logs debería aparecer que está
desplegando como sitio estático/SPA y no como servidor Node.

### Opción B — Nixpacks + Publish Directory

En la aplicación de Dokploy:

- **Build Type:** `Nixpacks`
- **Build Command:** `npm run build`
  - Si la interfaz no muestra el campo, define `NIXPACKS_BUILD_CMD=npm run build`.
- **Publish Directory:** `dist`
- **Dominio:** puerto `80`
- **Variables de entorno de build:**
  - `API_URL_PROD=https://tu-api-publica.cl`
  - `API_URL_DEV` no es necesaria en producción.

Dokploy ejecutará el build, tomará `dist/` y lo servirá con Nginx. El proceso
Node solo existe durante el build; al ejecutar la app no queda ningún servidor
Node.

### Opción C — Dockerfile incluido

El repositorio incluye `Dockerfile` y `nginx.conf`. En Dokploy:

- **Build Type:** `Dockerfile`
- **Dockerfile Path:** `Dockerfile`
- **Docker Context Path:** `.`
- **Build-time Argument:** `API_URL_PROD=https://tu-api-publica.cl`
- **Dominio:** puerto `80`

El Dockerfile compila con Node y luego copia solo `dist/` a una imagen Nginx.
También puedes construir la imagen en CI y desplegarla desde un registry.

### Importante

- `API_URL_PROD` se incorpora al build. Si cambia, hay que **volver a
  desplegar**, no basta con reiniciar el contenedor.
- `js/env.js` se genera en cada build y el `nginx.conf` lo sirve con
  `Cache-Control: no-store`.
- El `.env` local no se sube al contenedor (`.dockerignore` lo excluye); en
  Dokploy configura las variables en el panel de la aplicación.
- Agrega el dominio real del frontend a `CORS_ORIGIN` en el backend y asegúrate
  de que `API_URL_PROD` sea HTTPS.
- La app tiene dos HTML (`index.html` y `torneo.html`); no es una SPA con rutas
  del navegador, así que no necesita fallback de SPA.

## Endpoints utilizados

Solo se consumen los endpoints públicos descritos en `api-publica-rest.md`:

- `GET /partidos` (partidos en vivo)
- `GET /partidos/resultados`
- `GET /partidos/proximos`
- `GET /partidos/pendientes`
- `GET /partidos/llaves`

Sin cookies, sin `Authorization` y sin WebSocket. El polling se pausa cuando la
pestaña queda oculta.
