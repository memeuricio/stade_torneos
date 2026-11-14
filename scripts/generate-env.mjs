import { generateEnvFile } from './env-lib.mjs';

try {
  const config = await generateEnvFile();
  console.log('[env] js/env.js actualizado correctamente.');
  console.log(`[env] Desarrollo: ${config.dev}`);
  console.log(`[env] Producción: ${config.prod}`);
  if (config.prod.includes('api.example.com')) {
    console.warn(
      '[env] Aviso: API_URL_PROD sigue siendo el placeholder. ' +
        'Cámbialo en .env antes de publicar en producción.'
    );
  }
} catch (error) {
  console.error(`[env] Error: ${error.message}`);
  process.exitCode = 1;
}
