import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { generateEnvFile, ROOT } from './env-lib.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
};

function resolveRequestPath(url) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  } catch {
    return null;
  }

  if (pathname === '/') pathname = '/index.html';

  // No servir dotfiles (.env, .git, etc.).
  if (pathname.split('/').some((part) => part.startsWith('.') && part !== '.well-known')) {
    return null;
  }

  let filePath = path.resolve(ROOT, '.' + pathname);
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) return null;
  if (pathname.endsWith('/')) filePath = path.join(filePath, 'index.html');
  return filePath;
}

async function start() {
  const config = await generateEnvFile();
  const server = createServer(async (req, res) => {
    const filePath = resolveRequestPath(req.url || '/');
    if (!filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('403 — Acceso denegado');
      return;
    }

    try {
      const info = await stat(filePath);
      if (info.isDirectory()) {
        res.writeHead(302, { Location: req.url.replace(/\/?$/, '/') });
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      createReadStream(filePath).pipe(res);
    } catch (error) {
      if (error.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('404 — No encontrado');
        return;
      }
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('500 — Error interno');
    }
  });

  server.listen(config.port, '127.0.0.1', () => {
    console.log(`[dev] Sitio disponible en http://localhost:${config.port}`);
    console.log(`[dev] API local configurada en ${config.dev}`);
    console.log(
      '[dev] Recuerda agregar http://localhost:' +
        config.port +
        ' a CORS_ORIGIN en el backend si corresponde.'
    );
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(
        `[dev] El puerto ${config.port} ya está ocupado. ` +
          'Cambia DEV_PORT en .env o cierra el otro proceso.'
      );
    } else {
      console.error(`[dev] Error del servidor: ${error.message}`);
    }
    process.exitCode = 1;
  });
}

start().catch((error) => {
  console.error(`[dev] No se pudo iniciar: ${error.message}`);
  process.exitCode = 1;
});
