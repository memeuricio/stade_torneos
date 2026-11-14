import { cp, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { generateEnvFile, ROOT } from './env-lib.mjs';

const DIST = path.join(ROOT, 'dist');
const ENTRIES = ['index.html', 'torneo.html', 'assets', 'css', 'js', 'tennisball.svg'];

try {
  const config = await generateEnvFile();
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });

  for (const entry of ENTRIES) {
    await cp(path.join(ROOT, entry), path.join(DIST, entry), {
      recursive: true,
      filter: (source) => !source.includes(`${path.sep}.git${path.sep}`),
    });
  }

  console.log('[build] Carpeta dist/ generada.');
  console.log(`[build] API en desarrollo: ${config.dev}`);
  console.log(`[build] API en producción: ${config.prod}`);
  if (config.prod.includes('api.example.com')) {
    console.warn(
      '[build] Aviso: API_URL_PROD sigue siendo el placeholder. ' +
        'Cámbialo en .env y vuelve a ejecutar npm run build.'
    );
  }
  console.log('[build] Sube el contenido de dist/ a tu hosting estático.');
} catch (error) {
  console.error(`[build] Error: ${error.message}`);
  process.exitCode = 1;
}
