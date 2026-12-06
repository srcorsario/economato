/**
 * Restablece la contraseña de un usuario directamente en la base de datos.
 *
 * Uso:
 *   node herramientas/resetear-password.mjs <usuario> <nueva-contraseña>
 *
 * Útil si se pierde la contraseña del único usuario de economato.
 * La aplicación debe haberse arrancado al menos una vez (data/db.json).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../src/auth.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const [username, password] = process.argv.slice(2);

if (!username || !password) {
  console.error('Uso: node herramientas/resetear-password.mjs <usuario> <nueva-contraseña>');
  process.exit(1);
}

if (password.length < 6) {
  console.error('La contraseña debe tener al menos 6 caracteres.');
  process.exit(1);
}

if (!fs.existsSync(DB_FILE)) {
  console.error(`No existe ${DB_FILE}. Arranca la aplicación al menos una vez.`);
  process.exit(1);
}

const db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
const user = db.users.find((u) => u.username === String(username).trim().toLowerCase());

if (!user) {
  console.error(`No existe el usuario «${username}».`);
  console.error(`Usuarios disponibles: ${db.users.map((u) => u.username).join(', ')}`);
  process.exit(1);
}

user.passwordHash = hashPassword(password);
const tmp = `${DB_FILE}.tmp`;
fs.writeFileSync(tmp, JSON.stringify(db, null, 1), 'utf8');
fs.renameSync(tmp, DB_FILE);

console.log(`Contraseña actualizada para «${user.username}».`);
