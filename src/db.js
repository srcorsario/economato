import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrarCatalogo } from './catalogo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SEED_FILE = path.join(DATA_DIR, 'seed.json');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

let state = null;
let backupDay = null;

export function initDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  if (!fs.existsSync(DB_FILE)) {
    let seedFile = SEED_FILE;
    if (!fs.existsSync(seedFile)) {
      // Permite usar un directorio de datos externo (Docker, volumen, etc.)
      // manteniendo el catálogo inicial incluido en el repositorio.
      seedFile = path.join(ROOT, 'data', 'seed.json');
    }
    if (!fs.existsSync(seedFile)) {
      throw new Error(`No se encuentra el catálogo inicial en ${SEED_FILE}`);
    }
    const seed = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
    state = {
      version: 1,
      createdAt: new Date().toISOString(),
      departments: seed.departments,
      categories: seed.categories,
      articles: seed.articles,
      users: seed.users,
      orders: [],
    };
    persist();
    console.log(`[db] Base de datos creada en ${DB_FILE}`);
  } else {
    state = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    state.orders = Array.isArray(state.orders) ? state.orders : [];
    console.log(`[db] ${DB_FILE} — ${state.orders.length} pedidos guardados`);
  }

  const migracion = migrarCatalogo(state);
  if (migracion.changed) {
    persist();
    console.log('[db] Catálogo actualizado: colores, vinos y formatos de caja.');
  }

  return state;
}

export function getState() {
  if (!state) throw new Error('La base de datos no está inicializada');
  return state;
}

export function getDataDir() {
  return DATA_DIR;
}

export function persist() {
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 1), 'utf8');
  fs.renameSync(tmp, DB_FILE);
  maybeBackup();
}

function maybeBackup() {
  const day = new Date().toISOString().slice(0, 10);
  if (backupDay === day) return;
  try {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    const dest = path.join(BACKUPS_DIR, `db-${day}.json`);
    if (!fs.existsSync(dest)) fs.copyFileSync(DB_FILE, dest);
    backupDay = day;
    pruneBackups();
  } catch (err) {
    console.error('[db] No se pudo crear la copia de seguridad diaria:', err.message);
  }
}

function pruneBackups() {
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => /^db-\d{4}-\d{2}-\d{2}\.json$/.test(f))
    .sort();
  for (const old of files.slice(0, Math.max(0, files.length - 90))) {
    fs.rmSync(path.join(BACKUPS_DIR, old), { force: true });
  }
}
