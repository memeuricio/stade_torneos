import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseEnv(raw) {
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const equals = trimmed.indexOf('=');
    if (equals === -1) continue;
    const key = trimmed.slice(0, equals).trim();
    let value = trimmed.slice(equals + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) values[key] = value;
  }
  return values;
}

async function readEnvFile(name) {
  try {
    return parseEnv(await readFile(path.join(ROOT, name), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

function readProcessEnv() {
  const values = {};
  for (const name of ['API_URL_DEV', 'API_URL_PROD', 'DEV_PORT']) {
    const value = process.env[name];
    if (value !== undefined && value !== '') values[name] = value;
  }
  return values;
}

export async function readConfig() {
  const env = {
    ...(await readEnvFile('.env')),
    ...(await readEnvFile('.env.local')),
    // En Dokploy/CI las variables se definen en el panel de la aplicación.
    ...readProcessEnv(),
  };

  return {
    dev: normalizeUrl('API_URL_DEV', env.API_URL_DEV || 'http://localhost:3002'),
    prod: normalizeUrl('API_URL_PROD', env.API_URL_PROD || 'https://api.example.com'),
    port: normalizePort(env.DEV_PORT || 5174),
  };
}

function normalizeUrl(name, value) {
  if (!value) throw new Error(`Falta la variable ${name} en .env`);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} no es una URL válida: ${value}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${name} debe usar http:// o https://`);
  }
  return value.replace(/\/+$/, '');
}

function normalizePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`DEV_PORT no es un puerto válido: ${value}`);
  }
  return port;
}

export async function generateEnvFile() {
  const config = await readConfig();
  const payload = {
    API_URL_DEV: config.dev,
    API_URL_PROD: config.prod,
    DEV_PORT: config.port,
  };

  const output = [
    '/* Archivo generado automáticamente por scripts/generate-env.mjs.',
    ' * No editar a mano: cambia .env y ejecuta `npm run env`.',
    ' */',
    `window.MT1000_ENV = Object.freeze(${JSON.stringify(payload, null, 2)});`,
    '',
  ].join('\n');

  await mkdir(path.join(ROOT, 'js'), { recursive: true });
  await writeFile(path.join(ROOT, 'js', 'env.js'), output, 'utf8');
  return config;
}
