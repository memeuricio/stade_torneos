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

## Endpoints utilizados

Solo se consumen los endpoints públicos descritos en `api-publica-rest.md`:

- `GET /partidos` (partidos en vivo)
- `GET /partidos/resultados`
- `GET /partidos/proximos`
- `GET /partidos/pendientes`
- `GET /partidos/llaves`

Sin cookies, sin `Authorization` y sin WebSocket. El polling se pausa cuando la
pestaña queda oculta.
