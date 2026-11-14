# API pública REST — Guía de integración para el frontend externo

**Fecha:** 2026-11-12  
**Alcance:** endpoints REST públicos del backend `websocket` que puede consumir un frontend distinto al de operadores.  
**Restricción principal:** **no usar Socket.IO**. Toda la integración es REST con polling controlado.

> Esta guía describe el contrato **tal como está implementado hoy**. No requiere autenticación, cookies ni sesión. La única habilitación necesaria en el backend es agregar el origen del nuevo frontend a `CORS_ORIGIN`.

---

## 0. Resumen para el agente implementador

- Consumir únicamente los endpoints de la sección 3.
- No enviar cookies ni cabecera `Authorization`.
- No instalar ni importar `socket.io-client`.
- No llamar rutas `/auth/*`, `/admin/*`, `/competidor/*`, `/voluntario/*`, `/organizador/*`, `/perfil/*` ni `/hub/*`.
- Tolerar campos `null`, campos nuevos y valores de estado desconocidos.
- Ordenar en el cliente: el backend no garantiza el orden de `/partidos` y algunos endpoints vienen en orden descendente.
- Renderizar fechas y horas en `America/Santiago`.
- Respetar los límites de tasa y aplicar backoff ante `429`.

---

## 1. Prerrequisitos de despliegue (bloqueantes)

### 1.1 CORS

El backend usa una lista explícita de orígenes cuando `CORS_ORIGIN` está definido. Un origen no listado **no recibe** `Access-Control-Allow-Origin` y el navegador bloquea la lectura de la respuesta (aunque el servidor responda `200`).

Antes de desarrollar contra el backend desplegado:

1. Agregar el origen exacto del nuevo frontend a `CORS_ORIGIN` en `websocket/.env`, separado por comas. Ejemplo:

   ```env
   CORS_ORIGIN=https://torneos.example.com,https://www.torneos.example.com
   ```

2. Reiniciar el backend.
3. Verificar:

   ```bash
   curl -s -D - -o /dev/null \
     -H "Origin: https://torneos.example.com" \
     https://api.example.com/partidos/proximos
   ```

   Debe aparecer:

   ```http
   Access-Control-Allow-Origin: https://torneos.example.com
   Vary: Origin
   ```

Notas:

- El origen incluye esquema, host y puerto. `https://torneos.example.com` y `https://www.torneos.example.com` son orígenes distintos.
- No se puede usar `*` porque el backend envía `Access-Control-Allow-Credentials: true`.
- Los endpoints públicos no necesitan cookies: usar `credentials: "omit"` (fetch) o no configurar `withCredentials` (Axios).
- En desarrollo local, si `CORS_ORIGIN` está definido, agrega también `http://localhost:<puerto>` (por ejemplo `http://localhost:5173`). El fallback que acepta cualquier localhost solo aplica cuando `CORS_ORIGIN` está vacío.
- Si el nuevo frontend se renderiza en servidor (SSR), CORS no aplica, pero todos los requests salen desde la misma IP y comparten el límite por IP.

### 1.2 HTTPS y contenido mixto

Si el nuevo frontend se sirve por HTTPS, el backend y las imágenes también deben ser HTTPS. Revisar:

- `PUBLIC_BASE_URL` del backend.
- `MINIO_USE_SSL=true` si las fotos de perfil viven en MinIO.
- `Content-Security-Policy` del nuevo frontend: permitir en `img-src` el host del backend, el host de MinIO y `https://flagcdn.com` (las banderas son externas).

### 1.3 Compresión

El backend **no monta middleware de compresión**. Si el proxy inverso no comprime, `/partidos` y `/partidos/llaves` viajan completos (~595 KB y ~562 KB respectivamente con los datos actuales). Tenerlo en cuenta para la estrategia de polling.

---

## 2. Convenciones de la API

| Tema | Regla |
|---|---|
| Formato | JSON UTF-8, `Content-Type: application/json; charset=utf-8` |
| Envoltura | No hay envelope: las respuestas son arrays u objetos directos |
| Paginación | No existe; cada endpoint devuelve el conjunto completo |
| Filtros | No existen parámetros de consulta |
| Auth | Ninguna en los endpoints de esta guía |
| IDs | Numéricos (`number`) |
| Fechas | ISO 8601 con `Z` o `null` |
| Horas de inicio | String `"HH:MM:SS"` o `null` |
| Nulls | Frecuentes en jugadores, cancha, fecha y marcador |
| Orden | No confiar en el orden salvo que se indique |
| ETag | Express envía `ETag` débil; se puede revalidar con `If-None-Match` y recibir `304` |
| Errores | `429` con `{ "error": "..." }`; `500` con `{ "error": "...", "message": "..." }` |
| Rate limit | Cabeceras `RateLimit` y `RateLimit-Policy`; en `429`, `Retry-After` |

### 2.1 Rate limiting para anónimos

Sin credencial, el límite general se cuenta por **IP**. Valores por defecto:

- `RATE_LIMIT_GENERAL_MAX`: 6000 requests / 15 min por IP.
- `RATE_LIMIT_IP_MAX`: 30000 requests / 15 min por IP (red de seguridad).

Para una audiencia distribuida (cada visitante con su IP) es holgado. Para SSR o un poller centralizado, 6000/15 min ≈ 6,7 req/s: suficiente para un polling de 1 request cada 5 s, pero no para ráfagas paralelas.

### 2.2 ETag y 304

`GET` responde con `ETag`. Ejemplo de revalidación:

```http
GET /partidos/resultados
If-None-Match: W/"a92f-KjtoNBbl0pQTFxI4PxMAaTYrZdE"
```

Respuesta: `304 Not Modified`, sin cuerpo. Útil para ahorrar ancho de banda; el servidor igual ejecuta la consulta.

`If-None-Match` no es una cabecera CORS safelisted: si se envía manualmente desde el navegador, dispara un preflight `OPTIONS`. El backend lo responde correctamente si el origen está permitido.

---

## 3. Catálogo de endpoints

| Método | Ruta | Devuelve | Peso aproximado | Uso recomendado |
|---|---|---|---|---|
| `GET` | `/partidos` | Todos los partidos | ~595 KB | Dataset maestro y partidos en vivo |
| `GET` | `/partidos/resultados` | Partidos `FINALIZADO` | ~43 KB | Página de resultados |
| `GET` | `/partidos/proximos` | Partidos `POR_DISPUTARSE` con cancha | ~45 KB | Próximos partidos |
| `GET` | `/partidos/pendientes` | Partidos `RESULTADO_PENDIENTE` | ~2 B si está vacío | Resultados por confirmar |
| `GET` | `/partidos/llaves` | Cuadros agrupados por categoría | ~562 KB | Pantalla de llaves |
| `GET` | `/health` | Estado del servicio y pools | ~155 B | Monitoreo, no UI |
| `GET` | `/uploads/<archivo>` | Imagen estática | Variable | Solo como URL de imágenes |

Los pesos son una medición del 2026-11-12 con 485 partidos, 20 categorías, 51 resultados y 61 próximos. Cambian con el torneo.

### 3.1 Smoke test

```bash
BASE=https://api.example.com

curl -s "$BASE/health"
curl -s "$BASE/partidos" | jq 'length'
curl -s "$BASE/partidos/resultados" | jq 'length'
curl -s "$BASE/partidos/proximos" | jq 'length'
curl -s "$BASE/partidos/pendientes" | jq 'length'
curl -s "$BASE/partidos/llaves" | jq 'map({categoria, tipo_participantes, tipo_juego, partidos: (.partidos | length)})'
```

`jq` es opcional; sirve para verificar que las respuestas son JSON válido y que los arrays tienen el tamaño esperado.

---

## 4. Detalle de endpoints

### 4.1 `GET /partidos`

Devuelve **todos** los juegos del evento en todos los estados: `EN_CURSO`, `FINALIZADO`, `POR_DISPUTARSE`, `BYE`, `SUSPENDIDO`, `CANCELADO`, `APLAZADO` y `RESULTADO_PENDIENTE`.

Es el **único endpoint REST que incluye partidos `EN_CURSO`**. No existe `GET /partidos/vivos`.

**Respuesta:** `PartidoCompleto[]`.

Campos:

| Campo | Tipo | Descripción |
|---|---|---|
| `juego_id` | number | ID del partido |
| `cancha_id` | number \| null | ID de cancha; `null` si no está asignada |
| `cancha` | number \| null | Alias de `cancha_id`; no es el nombre de la cancha |
| `evento_id` | number \| null | ID del evento (hoy hay uno solo) |
| `a_jugador_1` | number \| null | `participante_id` del jugador A1 |
| `a_jugador_2` | number \| null | A2; solo dobles, puede ser `null` en BYE/placeholder |
| `b_jugador_1` | number \| null | B1 |
| `b_jugador_2` | number \| null | B2; solo dobles, puede ser `null` en BYE/placeholder |
| `tipo_participantes` | `HOMBRES` \| `MUJERES` \| `MIXTO` | Rama del torneo |
| `tipo_juego` | `SINGLES` \| `DOBLES` | Modalidad |
| `fecha_juego` | string \| null | Fecha en ISO 8601; ver §5.1 |
| `hora_inicio` | string \| null | `"HH:MM:SS"` en hora de Chile, sin zona |
| `estado` | `EstadoJuego` | Ver §5.2 |
| `ganador` | `"A"` \| `"B"` \| null | Lado ganador, no jugador |
| `categoria` | string \| null | `"+30"`, `"+35"`, … |
| `round` | string \| null | Etiqueta legacy, p. ej. `"1st Round"` |
| `creado_en` | string \| null | Timestamp ISO |
| `a_points` / `b_points` | `"0"` \| `"15"` \| `"30"` \| `"40"` \| `"AD"` | Puntos del game actual |
| `a_games` / `b_games` | number | **Legacy, sin uso.** Ignorar |
| `a_set1..a_set3` | number | Games del set 1..3, incluido el set en curso |
| `b_set1..b_set3` | number | Games del set 1..3, incluido el set en curso |
| `hora_termino` | string \| null | Timestamp ISO de término |
| `codigo_tabla` | string \| null | Código del cuadro |
| `numeracion` | number \| null | Numeración legacy |
| `round_number` | number \| null | Ronda del cuadro (1 = primera) |
| `draw_position` | number \| null | Posición 0-based dentro de ronda/grupo |
| `fase` | `"KO"` \| `"RR"` \| null | Eliminación directa o Round Robin |
| `grupo` | string \| null | Grupo RR, p. ej. `"Group A"` |
| `a_seed` / `b_seed` | number \| null | Seed del lado/equipo |
| `ultimo_marcador_por` | number \| null | `participante_id` del último operador |
| `ultimo_marcador_en` | string \| null | Timestamp ISO del último cambio |
| `nombre_pa1` | string \| null | Nombre del jugador A1 |
| `apellido_pa1` | string \| null | Apellido del jugador A1 |
| `pais_pa1` | string \| null | País |
| `abreviado_pa1` | string \| null | Código de país, p. ej. `CHI` |
| `bandera_pa1` | string \| null | URL absoluta de la bandera |
| `nombre_ultimo_marcador` | string \| null | Nombre del operador |
| `apellido_ultimo_marcador` | string \| null | Apellido del operador |
| `foto_ultimo_marcador` | string \| null | URL absoluta de la foto aprobada |
| `tipo_ultimo_marcador` | `ADMIN` \| `VOLUNTARIO` \| `ORGANIZADOR` \| `COMPETIDOR` \| null | Tipo de cuenta del operador |

Los campos `pa2`, `pb1` y `pb2` siguen el mismo patrón que `pa1`.

**No incluye** `foto_pa1`…`foto_pb2`. Para fotos de jugadores usar `/resultados`, `/pendientes` o `/proximos`.

Notas de implementación:

- `estado === "BYE"` no es un partido jugable: filtrarlo de listas de partidos y dibujarlo solo como slot de llave.
- Los placeholders pueden tener jugadores `null`; no asumir que siempre hay 2 o 4 nombres.
- `cancha_id` puede ser `null`.
- No hay orden garantizado: ordenar por `fecha_juego`, `hora_inicio` y `juego_id`.
- Para “en vivo”: `partidos.filter(p => p.estado === "EN_CURSO")`.
- `a_setN`/`b_setN` contienen el marcador del set en curso; `a_points`/`b_points`, el game actual.

Ejemplo mínimo:

```json
[
  {
    "juego_id": 1183770845,
    "cancha_id": 1,
    "cancha": 1,
    "evento_id": 2,
    "a_jugador_1": 800214115,
    "a_jugador_2": null,
    "b_jugador_1": 800214116,
    "b_jugador_2": null,
    "tipo_participantes": "HOMBRES",
    "tipo_juego": "SINGLES",
    "fecha_juego": "2026-11-09T03:00:00.000Z",
    "hora_inicio": "20:30:00",
    "estado": "EN_CURSO",
    "ganador": null,
    "categoria": "+30",
    "a_points": "30",
    "b_points": "15",
    "a_set1": 4,
    "b_set1": 3,
    "fase": "KO",
    "round_number": 1,
    "draw_position": 10,
    "nombre_pa1": "Nombre",
    "apellido_pa1": "Apellido",
    "pais_pa1": "Chile",
    "abreviado_pa1": "CHI",
    "bandera_pa1": "https://flagcdn.com/...",
    "ultimo_marcador_por": 800214115,
    "ultimo_marcador_en": "2026-11-12T18:22:26.850Z",
    "nombre_ultimo_marcador": "Nombre",
    "apellido_ultimo_marcador": "Apellido",
    "foto_ultimo_marcador": null,
    "tipo_ultimo_marcador": "COMPETIDOR"
  }
]
```

---

### 4.2 `GET /partidos/resultados`

Devuelve los partidos `FINALIZADO` (historial completo), con fotos de jugadores.

**Respuesta:** `PartidoResultado[]`.

Campos: `cancha_id`, `juego_id`, `tipo_participantes`, `tipo_juego`, `fecha_juego`, `hora_inicio`, `estado`, `ganador`, `categoria`, `a_points`, `b_points`, `a_set1..3`, `b_set1..3`, `hora_termino`, y los bloques de jugadores con `nombre_`, `apellido_`, `pais_`, `abreviado_`, `bandera_` y `foto_pa1`…`foto_pb2`.

No incluye `evento_id`, `codigo_tabla`, `numeracion`, `round`, `round_number`, `draw_position`, `fase`, `grupo`, seeds, `cancha` (alias), `a_games`/`b_games` ni datos del último operador.

Notas:

- Orden del backend: `fecha_juego DESC, hora_termino DESC`. En PostgreSQL, `DESC` deja los `NULL` primero; hay partidos finalizados sin fecha. **Ordenar en el cliente** si se necesita cronología.
- `fecha_juego` y `hora_termino` pueden ser `null`.
- `ganador` es `"A"` o `"B"`; usarlo junto con los nombres de cada lado.
- `a_points`/`b_points` no son el resultado final; el resultado son los sets.

---

### 4.3 `GET /partidos/proximos`

Devuelve solo partidos `POR_DISPUTARSE` **con cancha asignada**.

**Respuesta:** `PartidoProximo[]`.

Campos: `cancha_id`, `juego_id`, `tipo_participantes`, `tipo_juego`, `fecha_juego`, `hora_inicio`, `estado`, `ganador`, `categoria` y los bloques de jugadores con foto (`nombre_pa1`, …, `foto_pb2`).

No incluye marcador (`a_points`, sets), ni metadatos de cuadro, ni `evento_id`.

Notas:

- Orden del backend: `fecha_juego DESC, hora_inicio DESC` (del más lejano al más próximo). **Reordenar ascendente** para una agenda.
- No es el universo completo de programados: los partidos sin cancha (placeholders) solo aparecen en `/partidos`.
- `fecha_juego`/`hora_inicio` pueden ser `null`.

---

### 4.4 `GET /partidos/pendientes`

Devuelve partidos en `RESULTADO_PENDIENTE` (el partido terminó pero el resultado espera confirmación).

**Respuesta:** `PartidoResultado[]` con la misma forma que `/partidos/resultados`.

Notas:

- Hoy puede devolver `[]` (la respuesta es `[]`, 2 bytes).
- Orden del backend: `hora_inicio DESC`.
- Para el público general conviene mostrarlos como “pendiente de confirmación” o no mostrarlos; no son resultados oficiales cerrados.

---

### 4.5 `GET /partidos/llaves`

Devuelve los partidos agrupados por categoría completa (`categoria + tipo_participantes + tipo_juego`).

**Respuesta:** `CategoriaLlave[]`:

```ts
interface CategoriaLlave {
  categoria: string | null;              // "+30"
  tipo_participantes: TipoParticipantes; // "HOMBRES" | "MUJERES" | "MIXTO"
  tipo_juego: TipoJuego;                 // "SINGLES" | "DOBLES"
  codigo_tabla: string | null;           // null si la categoría mezcla fases/códigos
  partidos: PartidoLlave[];
}
```

`PartidoLlave` tiene los mismos campos que `PartidoCompleto` **excepto** `categoria`, `tipo_participantes` y `tipo_juego` (viajan en el objeto padre). Conserva `codigo_tabla` dentro del partido. **No incluye `foto_pa*`**, sí `foto_ultimo_marcador`.

Orden del backend:

```
categoria, tipo_participantes, tipo_juego,
fase NULLS FIRST, grupo NULLS FIRST,
round_number NULLS FIRST, draw_position NULLS FIRST, juego_id
```

Notas de implementación:

- `fase === "KO"`: cuadro de eliminación directa. Agrupar por `round_number` y ordenar por `draw_position`.
- `fase === "RR"`: Round Robin. Agrupar por `grupo`; las posiciones **no vienen calculadas**. Hay que calcularlas en el cliente (ver §5.3).
- `estado === "BYE"` ocupa un slot pero no se juega.
- Un partido puede tener jugadores `null` (placeholder “por definir”).
- `round_number` y `draw_position` pueden ser `null` en datos legacy; usar `round` y `juego_id` como fallback.
- No hay endpoint de “llave de una sola categoría”: filtrar el array en el cliente.
- Es el endpoint más pesado después de `/partidos`; cachearlo y no refrescarlo con la misma frecuencia.

---

### 4.6 `GET /health`

Monitoreo. No usar para la UI.

```json
{
  "ok": true,
  "ts": 1794510519080,
  "db": {
    "general": { "max": 10, "total": 0, "inactivos": 0, "en_espera": 0 },
    "marcador": { "max": 4, "total": 0, "inactivos": 0, "en_espera": 0 }
  }
}
```

No está detrás del limitador global por IP (se monta antes), pero no debe usarse como health check masivo desde el navegador.

---

### 4.7 `GET /uploads/<archivo>`

No es una API. Es el servidor estático de fotos subidas desde Configuraciones. Las URLs llegan dentro de `foto_ultimo_marcador` y son absolutas. No construir URLs manualmente ni listar el directorio; usar el valor tal cual.

Las fotos de jugadores de los hubs viven en MinIO y también llegan como URL absoluta en `foto_pa1`…`foto_pb2`.

---

## 5. Modelo de datos y reglas de presentación

### 5.1 Fechas y horas

| Campo | Origen | Formato recibido | Cómo tratarlo |
|---|---|---|---|
| `fecha_juego` | PostgreSQL `DATE` | ISO con `Z`, p. ej. `2026-11-09T03:00:00.000Z` | Es una **fecha sin hora** serializada como timestamp. El día del torneo es la parte `YYYY-MM-DD` (`iso.slice(0, 10)`). No convertir el instante a otra zona para obtener el día |
| `hora_inicio` | PostgreSQL `TIME` | `"20:30:00"` | Es hora de Chile sin zona. No agregar `Z` ni convertir |
| `hora_termino` | PostgreSQL `TIMESTAMP` | ISO con `Z` o `null` | Mostrar en `America/Santiago` con `Intl` |
| `creado_en` | PostgreSQL `TIMESTAMP` | ISO con `Z` o `null` | Mostrar en `America/Santiago` con `Intl` |
| `ultimo_marcador_en` | PostgreSQL `TIMESTAMPTZ` | ISO con `Z` o `null` | Mostrar en `America/Santiago` con `Intl` |

**Advertencia sobre `fecha_juego`:** node-postgres convierte la columna `DATE` a un `Date` usando la zona horaria del servidor y luego se serializa a UTC. Hoy el backend corre en Chile (`2026-11-09T03:00:00.000Z`), así que la parte `YYYY-MM-DD` es el día correcto. Si el backend se despliega en una zona al este de UTC, esa parte podría desplazarse; el arreglo de contrato es que el backend entregue `fecha_juego` como `"YYYY-MM-DD"`. Mientras tanto, no uses `new Date(iso)` para decidir el día del torneo.

`hora_termino` y `creado_en` son `TIMESTAMP` sin zona: el backend los serializa usando su zona (hoy Chile). Si el deploy cambia de zona horaria, esos valores también cambian de contrato.

Helpers recomendados:

```ts
const TZ = "America/Santiago";

// Fecha sin hora: "2026-11-09T03:00:00.000Z" -> "2026-11-09"
export function fechaDelTorneo(iso: string | null): string | null {
  if (!iso) return null;
  const ymd = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null;
}

// Construir en local para mostrar, sin pasar por UTC.
export function parseLocalDate(ymd: string | null): Date | null {
  if (!ymd) return null;
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function formatFecha(iso: string | null): string {
  const d = parseLocalDate(fechaDelTorneo(iso));
  if (!d) return "Por programar";
  return new Intl.DateTimeFormat("es-CL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

export function formatHora(hora: string | null): string {
  if (!hora) return "Por programar";
  return hora.slice(0, 5); // "20:30:00" -> "20:30"
}

export function formatTimestamp(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("es-CL", {
    timeZone: TZ,
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}
```

No usar `getHours()` ni `getUTCHours()` para mostrar horas del torneo. No usar `new Date("2026-11-09")` para una fecha sin hora: en Chile puede caer el día anterior.

Para ordenar por fecha y hora, usar el ISO original de `fecha_juego` (ya es ordenable) y el string `"HH:MM:SS"` de `hora_inicio` (también ordenable lexicográficamente). Para mostrar, formatear ambos por separado es más simple y evita reconstruir zonas horarias a mano.

### 5.2 Estados

| Estado | Significado | Mostrar en |
|---|---|---|
| `POR_DISPUTARSE` | Programado, aún no empieza | Agenda / próximos |
| `EN_CURSO` | En juego | Marcador en vivo |
| `FINALIZADO` | Terminado y confirmado | Resultados |
| `RESULTADO_PENDIENTE` | Terminó, resultado por confirmar | Pendientes (o tratar como no oficial) |
| `SUSPENDIDO` | Suspendido | Estado especial |
| `CANCELADO` | Cancelado | Estado especial |
| `APLAZADO` | Aplazado | Estado especial |
| `BYE` | Pase directo / slot vacío de cuadro | Solo llaves |

`ganador` solo tiene sentido en `FINALIZADO` (y potencialmente en `RESULTADO_PENDIENTE`). Es `"A"` o `"B"`.

### 5.3 Round Robin: standings no incluidos

`/partidos/llaves` no devuelve posiciones. El frontend actual las calcula con este criterio (ITF), que se puede replicar:

1. Considerar solo partidos `fase === "RR"` del grupo.
2. Por cada lado/equipo, acumular:
   - `pj`: partidos jugados (solo cerrados).
   - `g` / `p`: partidos ganados/perdidos.
   - `setsG` / `setsP`: sets ganados/perdidos.
   - `gamesG` / `gamesP`: games ganados/perdidos.
3. Un partido cuenta si `ganador === "A" | "B"` o `estado === "FINALIZADO"`.
4. Ordenar por: `g` DESC, diferencia de sets DESC, diferencia de games DESC, nombre ASC.

Para identificar un equipo en dobles, usar la pareja `a_jugador_1`/`a_jugador_2` (o los nombres si el ID es `null`).

### 5.4 Identidad de jugadores

- En `/partidos` y `/partidos/llaves`, `a_jugador_1`…`b_jugador_2` son `participante_id`. Sirven para correlacionar partidos, no para autenticación.
- `/partidos/resultados`, `/partidos/pendientes` y `/partidos/proximos` **no incluyen** los IDs de los jugadores; solo nombres, apellidos, país, bandera y foto. Si se necesita correlacionar, usar `/partidos` o `/partidos/llaves`.
- No existe endpoint público de perfil de jugador. `GET /hub/usuarios/:participanteId` requiere sesión del hub y **no** debe usarse.
- Los nombres pueden ser `null` en BYE, placeholders o datos incompletos.
- En dobles, mostrar la pareja completa; en singles, `a_jugador_2` y `b_jugador_2` son `null`.

### 5.5 Fotos y banderas

- `foto_pa*` y `foto_ultimo_marcador` son URLs absolutas (`http://` o `https://`) o `null`.
- `bandera_pa*` apunta a `https://flagcdn.com/...` o es `null`.
- Si la foto es `null`, mostrar iniciales o un placeholder local. No inventar una URL.
- No cachear fotos con nombres de archivo predecibles: usar la URL completa.

---

## 6. Estrategia sin WebSocket

### 6.1 Frecuencias sugeridas

| Vista | Endpoint | Frecuencia | Condición |
|---|---|---|---|
| Partidos en vivo | `/partidos` | 20–30 s | Solo si hay al menos un `EN_CURSO` |
| Resultados | `/partidos/resultados` | 60 s | Solo si la pestaña está visible |
| Próximos | `/partidos/proximos` | 60 s | Solo si la pestaña está visible |
| Pendientes | `/partidos/pendientes` | 60–120 s | Poco frecuente |
| Llaves | `/partidos/llaves` | 5–10 min o bajo demanda | Cachear en memoria |
| Salud | `/health` | 60 s | Solo monitoreo, no UI |

Reglas:

1. Pausar el polling cuando `document.visibilityState === "hidden"`.
2. Revalidar al volver a la pestaña (`visibilitychange`) y al recuperar red (`online`).
3. Evitar requests duplicados: cancelar el anterior con `AbortController` o ignorar respuestas viejas por timestamp.
4. Ante `429`, leer `Retry-After` y aplicar backoff exponencial con jitter.
5. Ante `5xx`, reintentar con backoff; no martillar.
6. Si se usa SSR, cachear en el servidor y compartir entre visitantes para no consumir el límite por IP.

### 6.2 Ejemplo de cliente con Axios

```ts
import axios from "axios";

export const apiPublica = axios.create({
  baseURL: import.meta.env.VITE_API_PUBLICA_URL, // https://api.example.com
  timeout: 15_000,
  headers: { Accept: "application/json" },
  // Sin withCredentials: los endpoints son públicos.
});
```

```ts
import { apiPublica } from "./apiPublica";
import type {
  PartidoCompleto,
  PartidoResultado,
  PartidoProximo,
  CategoriaLlave,
} from "./tipos";

export const getPartidos = async (signal?: AbortSignal) => {
  const { data } = await apiPublica.get<PartidoCompleto[]>("/partidos", { signal });
  return data;
};

export const getResultados = async (signal?: AbortSignal) => {
  const { data } = await apiPublica.get<PartidoResultado[]>("/partidos/resultados", { signal });
  return data;
};

export const getProximos = async (signal?: AbortSignal) => {
  const { data } = await apiPublica.get<PartidoProximo[]>("/partidos/proximos", { signal });
  return data;
};

export const getPendientes = async (signal?: AbortSignal) => {
  const { data } = await apiPublica.get<PartidoResultado[]>("/partidos/pendientes", { signal });
  return data;
};

export const getLlaves = async (signal?: AbortSignal) => {
  const { data } = await apiPublica.get<CategoriaLlave[]>("/partidos/llaves", { signal });
  return data;
};
```

### 6.3 Polling con pausa

```ts
export function crearPolling(
  tarea: (signal: AbortSignal) => Promise<void>,
  intervaloMs: number,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let controller: AbortController | null = null;
  let activo = true;

  const ejecutar = async () => {
    if (!activo || document.visibilityState === "hidden") return;
    controller?.abort();
    controller = new AbortController();
    try {
      await tarea(controller.signal);
    } catch (err) {
      if ((err as Error).name !== "CanceledError") {
        console.error("[polling]", err);
      }
    } finally {
      if (activo) timer = setTimeout(ejecutar, intervaloMs);
    }
  };

  const onVisible = () => {
    if (document.visibilityState === "visible") {
      if (timer) clearTimeout(timer);
      void ejecutar();
    }
  };

  document.addEventListener("visibilitychange", onVisible);
  void ejecutar();

  return () => {
    activo = false;
    controller?.abort();
    if (timer) clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
```

### 6.4 Revalidación con ETag (opcional)

```ts
const etags = new Map<string, { etag: string; data: unknown }>();

export async function getConEtag<T>(path: string): Promise<T> {
  const prev = etags.get(path);
  const res = await apiPublica.get<T>(path, {
    validateStatus: (s) => s === 200 || s === 304,
    headers: prev ? { "If-None-Match": prev.etag } : undefined,
  });

  if (res.status === 304 && prev) return prev.data as T;

  const etag = res.headers.etag as string | undefined;
  if (etag) etags.set(path, { etag, data: res.data });
  return res.data;
}
```

Si no se quiere preflight, omitir `If-None-Match` y asumir la descarga completa.

---

## 7. Tipos TypeScript de referencia

```ts
export type EstadoJuego =
  | "POR_DISPUTARSE"
  | "EN_CURSO"
  | "FINALIZADO"
  | "SUSPENDIDO"
  | "CANCELADO"
  | "APLAZADO"
  | "RESULTADO_PENDIENTE"
  | "BYE";

export type TipoParticipantes = "HOMBRES" | "MUJERES" | "MIXTO";
export type TipoJuego = "SINGLES" | "DOBLES";
export type Puntos = "0" | "15" | "30" | "40" | "AD";
export type Fase = "KO" | "RR";
export type Ganador = "A" | "B";
export type TipoOperador = "ADMIN" | "VOLUNTARIO" | "ORGANIZADOR" | "COMPETIDOR";

export interface CamposJugador {
  nombre_pa1: string | null;
  apellido_pa1: string | null;
  pais_pa1: string | null;
  abreviado_pa1: string | null;
  bandera_pa1: string | null;

  nombre_pa2: string | null;
  apellido_pa2: string | null;
  pais_pa2: string | null;
  abreviado_pa2: string | null;
  bandera_pa2: string | null;

  nombre_pb1: string | null;
  apellido_pb1: string | null;
  pais_pb1: string | null;
  abreviado_pb1: string | null;
  bandera_pb1: string | null;

  nombre_pb2: string | null;
  apellido_pb2: string | null;
  pais_pb2: string | null;
  abreviado_pb2: string | null;
  bandera_pb2: string | null;
}

export interface IdsJugadores {
  a_jugador_1: number | null;
  a_jugador_2: number | null;
  b_jugador_1: number | null;
  b_jugador_2: number | null;
}

export interface JugadoresConFoto extends CamposJugador {
  foto_pa1: string | null;
  foto_pa2: string | null;
  foto_pb1: string | null;
  foto_pb2: string | null;
}

export interface PartidoCompleto extends CamposJugador, IdsJugadores {
  juego_id: number;
  cancha_id: number | null;
  cancha: number | null;
  evento_id: number | null;
  tipo_participantes: TipoParticipantes;
  tipo_juego: TipoJuego;
  fecha_juego: string | null;
  hora_inicio: string | null;
  estado: EstadoJuego;
  ganador: Ganador | null;
  categoria: string | null;
  round: string | null;
  creado_en: string | null;
  a_points: Puntos;
  b_points: Puntos;
  a_games: number;
  b_games: number;
  a_set1: number;
  a_set2: number;
  a_set3: number;
  b_set1: number;
  b_set2: number;
  b_set3: number;
  hora_termino: string | null;
  codigo_tabla: string | null;
  numeracion: number | null;
  round_number: number | null;
  draw_position: number | null;
  fase: Fase | null;
  grupo: string | null;
  a_seed: number | null;
  b_seed: number | null;
  ultimo_marcador_por: number | null;
  ultimo_marcador_en: string | null;
  nombre_ultimo_marcador: string | null;
  apellido_ultimo_marcador: string | null;
  foto_ultimo_marcador: string | null;
  tipo_ultimo_marcador: TipoOperador | null;
}

export type PartidoLlave = Omit<
  PartidoCompleto,
  "categoria" | "tipo_participantes" | "tipo_juego"
>;

export interface CategoriaLlave {
  categoria: string | null;
  tipo_participantes: TipoParticipantes;
  tipo_juego: TipoJuego;
  codigo_tabla: string | null;
  partidos: PartidoLlave[];
}

export interface PartidoResultado extends JugadoresConFoto {
  cancha_id: number | null;
  juego_id: number;
  tipo_participantes: TipoParticipantes;
  tipo_juego: TipoJuego;
  fecha_juego: string | null;
  hora_inicio: string | null;
  estado: EstadoJuego;
  ganador: Ganador | null;
  categoria: string | null;
  a_points: Puntos;
  b_points: Puntos;
  a_set1: number;
  a_set2: number;
  a_set3: number;
  b_set1: number;
  b_set2: number;
  b_set3: number;
  hora_termino: string | null;
}

export interface PartidoProximo extends JugadoresConFoto {
  cancha_id: number | null;
  juego_id: number;
  tipo_participantes: TipoParticipantes;
  tipo_juego: TipoJuego;
  fecha_juego: string | null;
  hora_inicio: string | null;
  estado: EstadoJuego;
  ganador: Ganador | null;
  categoria: string | null;
}
```

Nota: en `/partidos/llaves`, los items de `partidos` no traen `tipo_participantes` ni `tipo_juego`; usa los del objeto `CategoriaLlave`.

---

## 8. Checklist de aceptación

Antes de dar por terminada la integración:

- [ ] El origen del nuevo frontend está en `CORS_ORIGIN` y verificado con `curl`/DevTools.
- [ ] No se importa `socket.io-client` ni se abre ningún WebSocket.
- [ ] No se envían cookies ni `Authorization`.
- [ ] Solo se consumen los endpoints de la sección 3.
- [ ] Se manejan `null` en jugadores, cancha, fecha y hora.
- [ ] Se filtran `BYE` y placeholders de las listas de partidos.
- [ ] Se ordena en el cliente `/partidos`, `/resultados` y `/proximos`.
- [ ] Se renderizan fechas/horas en `America/Santiago` con `Intl`.
- [ ] Se distingue `FINALIZADO` de `RESULTADO_PENDIENTE`.
- [ ] Se calculan standings RR en el cliente si se muestran.
- [ ] Se manejan `429` con `Retry-After` y backoff.
- [ ] Se pausa el polling con la pestaña oculta.
- [ ] Se cachean `/partidos/llaves` y no se refrescan en cada render.
- [ ] Las imágenes usan la URL absoluta recibida, con fallback local.
- [ ] La CSP permite backend, MinIO y `flagcdn.com` en `img-src`.
- [ ] La UI muestra estados de carga y error sin bloquearse.
- [ ] No se muestran datos personales que no estén en la respuesta pública (RUT, nacimiento, contactos).

---

## 9. Fuera de alcance

No forman parte de esta integración y **no deben consumirse**:

- `POST /auth/login`, `/auth/activar`, `/auth/refresh`, `/auth/sesion`, `/auth/terminos` y alias de activación.
- `/auth/dev/hubs` y `/auth/dev/hub` (solo modo desarrollo; pueden no existir).
- `/admin/*`, `/general/*`, `/participantes`, `/paises`, `/presence/online`, `/push/*`.
- `/competidor/*`, `/voluntario/*`, `/organizador/*`, `/perfil/*`, `/hub/*`.
- `/partidos/logs`, `POST /partidos/updateCancha`.
- Socket.IO: eventos `vivo`, `res`, `pend`, `update_game`, `end_game`, `match_call`, `presence:update`, etc.

Tampoco existe endpoint público para:

- Metadata del evento (nombre, fechas, sede).
- Catálogo de canchas con nombres/patrocinadores.
- Perfil público de jugadores.
- Feed, avisos, clima, Player Care, sponsors o notificaciones.
- Standings Round Robin (se calculan en el cliente).
- Partidos en vivo aislados (se obtienen filtrando `/partidos`).
- Paginación o búsqueda server-side.

Si alguna de estas piezas se necesita, debe acordarse primero un endpoint nuevo con el equipo del backend.

---

## 10. Referencias internas (para mantenimiento del backend)

| Tema | Archivo |
|---|---|
| Montaje de rutas y CORS | `websocket/index.js` |
| Rutas públicas de partidos | `websocket/routes/partidos.routes.js` |
| Controladores y consultas | `websocket/controllers/partidos.controller.js` |
| Origen de las vistas | `esquema_db/torneos.sql` (sección de vistas) |
| Migración de cuadro | `websocket/migrations/20261022_017_cuadro_llaves.sql` |
| Migración de último operador | `websocket/migrations/20261106_026_ultimo_marcador.sql` |
| CORS | `websocket/middlewares/cors.js` |
| Rate limiting | `websocket/middlewares/rateLimit.js` |
| Tipos y parsers de PostgreSQL | `websocket/db_connection.js` |
| Lógica de llaves/standings (referencia) | `frontend_torneos/src/utils/llaves.js` |

---

## 11. Mejoras futuras sugeridas (no implementadas)

1. **Compresión**: agregar `compression` en Express o gzip/brotli en el proxy para reducir `/partidos` y `/partidos/llaves`.
2. **Endpoint de vivos**: `GET /partidos/vivos` con solo `EN_CURSO` para polling liviano (hoy hay que bajar ~595 KB para ver el marcador en vivo).
3. **Filtros/paginación**: `?categoria=`, `?estado=`, `?fecha=` para no transferir todo el torneo.
4. **`Cache-Control` explícito**: hoy solo hay `ETag`; una política explícita ayudaría a los clientes.
5. **Metadatos del evento**: endpoint público con nombre, fechas y sede si el frontend externo los necesita.

Cualquier cambio en la forma de las respuestas debe coordinarse con el frontend externo: no hay versión de API en la ruta (`/v1/...`).
