/**
 * Almacén de datos para el modo GitHub Pages.
 *
 * Lee y escribe JSON en un repositorio privado mediante la API de GitHub.
 * El token se guarda solo en el navegador (localStorage), nunca en el repositorio.
 */
import {
  agruparPorNombre,
  gruposNombresSimilares,
  migrarCatalogo,
  normalizarNombre,
  sincronizarFormatos,
} from './catalogo.js';
import { puedePedir, proximoDiaPedido } from './calendario.js';

const API_ROOT = 'https://api.github.com';
const CONFIG_KEY = 'economato.github.config';
const SESSION_KEY = 'economato.github.session';
const SESSION_MS = 12 * 60 * 60 * 1000;
const MONTH_CACHE_MS = 15000;

export class GhError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const memoryStorage = new Map();

function storageGet(key) {
  try {
    return globalThis.localStorage?.getItem(key) ?? memoryStorage.get(key) ?? null;
  } catch {
    return memoryStorage.get(key) ?? null;
  }
}

function storageSet(key, value) {
  memoryStorage.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    /* almacenamiento no disponible */
  }
}

function storageRemove(key) {
  memoryStorage.delete(key);
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    /* noop */
  }
}

function readJsonStorage(key) {
  const raw = storageGet(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

let config = readJsonStorage(CONFIG_KEY);
let repoInfo = null;
let catalogCache = null;
let usersCache = null;
let seedCache = null;
let session = readJsonStorage(SESSION_KEY);
const monthCache = new Map();

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });

/* ------------------------------------------------------------------ utilidades */

export function todayMadrid(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function monthOf(dateStr) {
  return String(dateStr).slice(0, 7);
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isValidMonth(value) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value));
}

function texto(value, max = 160) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function entero(value, max = 9999) {
  const n = Number.parseInt(String(value ?? '0'), 10);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(0, n));
}

function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

function normalizaModoPedido(value, fallback = 'ambos') {
  return ['ambos', 'cajas', 'paquetes', 'unidades'].includes(value) ? value : fallback;
}

function normalizaUnidadesPorCaja(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 9999) : null;
}

function normalizaUnidadesPorPaquete(value) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number.parseInt(value, 10);
  return [25, 50, 100].includes(n) ? n : null;
}

function normalizaColor(value, fallback = '#2f6b4f') {
  return /^#[0-9a-f]{6}$/i.test(String(value ?? '')) ? String(value) : fallback;
}

const COLORES_CATEGORIA = [
  '#2f6b4f',
  '#b76b3c',
  '#8a6d3b',
  '#5b7f6b',
  '#a0522d',
  '#6b7f8a',
  '#8c6b4f',
  '#4f6b8a',
  '#7a5f8a',
  '#6b8a5f',
];

function b64encode(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function b64decode(text) {
  const clean = String(text).replace(/\s/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password) {
  if (!globalThis.crypto?.subtle) {
    throw new GhError(500, 'Este navegador no permite cifrar contraseñas. Usa HTTPS.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 210000;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return {
    algorithm: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToHex(salt),
    hash: bytesToHex(new Uint8Array(bits)),
  };
}

async function verifyPassword(password, stored) {
  if (!stored?.salt || !stored?.hash || !globalThis.crypto?.subtle) return false;
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: hexToBytes(stored.salt),
        iterations: Number(stored.iterations) || 210000,
        hash: 'SHA-256',
      },
      key,
      256,
    );
    return bytesToHex(new Uint8Array(bits)) === stored.hash;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ GitHub API */

function requireConfig() {
  if (!config?.token || !config?.owner || !config?.repo) {
    throw new GhError(401, 'Configura la conexión con GitHub.');
  }
  return config;
}

function ghHeaders(extra = {}) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${requireConfig().token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

function contentsUrl(path = '') {
  const { owner, repo } = requireConfig();
  const encodedPath = String(path)
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  return `${API_ROOT}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`;
}

async function ghError(response) {
  let message = `Error de GitHub (${response.status})`;
  try {
    const data = await response.json();
    if (data?.message) message = data.message;
  } catch {
    /* noop */
  }
  if (response.status === 401) {
    message = 'La clave de GitHub no es válida o ha caducado. Vuelve a configurarla.';
  } else if (response.status === 403) {
    message = 'GitHub ha denegado el acceso. Revisa los permisos de la clave (Contents: Read and write).';
  } else if (response.status === 404) {
    message = 'No se encuentra el repositorio o el archivo. Revisa el propietario y el nombre.';
  } else if (response.status === 409 || response.status === 422) {
    message = 'Otra persona acaba de guardar. Reintentando…';
  } else if (response.status === 429) {
    message = 'Demasiadas peticiones a GitHub. Espera un momento.';
  }
  return new GhError(response.status, message);
}

async function ghRepo() {
  const { owner, repo } = requireConfig();
  const response = await fetch(`${API_ROOT}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`, {
    headers: ghHeaders(),
    cache: 'no-store',
  });
  if (!response.ok) throw await ghError(response);
  return response.json();
}

async function ghGet(path, { ref = requireConfig().branch } = {}) {
  const response = await fetch(`${contentsUrl(path)}?ref=${encodeURIComponent(ref)}`, {
    headers: ghHeaders(),
    cache: 'no-store',
  });
  if (response.status === 404) return null;
  if (!response.ok) throw await ghError(response);
  const json = await response.json();
  if (Array.isArray(json)) return { list: json, data: null, sha: null };
  return {
    data: JSON.parse(b64decode(json.content || '')),
    sha: json.sha,
    path: json.path,
  };
}

async function ghPut(path, data, sha, message, { omitBranch = false } = {}) {
  const body = {
    message,
    content: b64encode(JSON.stringify(data, null, 1)),
  };
  if (!omitBranch) body.branch = requireConfig().branch;
  if (sha) body.sha = sha;

  const response = await fetch(contentsUrl(path), {
    method: 'PUT',
    headers: ghHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await ghError(response);
  const json = await response.json();
  if (repoInfo) repoInfo.size = (repoInfo.size || 0) + 1;
  return json;
}

async function loadSeed() {
  if (seedCache) return seedCache;
  const url = new URL('../data/seed.json', import.meta.url);
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new GhError(500, 'No se ha podido cargar el catálogo inicial.');
  seedCache = await response.json();
  return seedCache;
}

async function createInitial(path, data, message) {
  const omitBranch = Boolean(repoInfo && repoInfo.size === 0);
  try {
    await ghPut(path, data, null, message, { omitBranch });
  } catch (error) {
    if (error.status === 409 || error.status === 422) {
      const current = await ghGet(path);
      if (current?.data) return current.data;
    }
    throw error;
  }
  return data;
}

async function ensureInit() {
  const seed = await loadSeed();

  const catalogFile = await ghGet('catalog.json');
  if (catalogFile?.data) {
    catalogCache = await catalogConMigracion(catalogFile);
  } else {
    catalogCache = seed.catalog;
    await createInitial('catalog.json', catalogCache, 'Catálogo inicial');
  }

  const usersFile = await ghGet('users.json');
  if (usersFile?.data) {
    usersCache = usersFile.data;
  } else {
    usersCache = { version: 1, users: seed.users };
    await createInitial('users.json', usersCache, 'Usuarios iniciales');
  }
}

async function catalogConMigracion(file) {
  const { catalog, changed } = migrarCatalogo(file.data);
  if (!changed) return file.data;
  try {
    await ghPut('catalog.json', catalog, file.sha, 'Actualizar catálogo: colores y formatos');
    return catalog;
  } catch (error) {
    if (error.status === 409 || error.status === 422) {
      const current = await ghGet('catalog.json');
      return current?.data ?? catalog;
    }
    throw error;
  }
}

async function ensureCatalog() {
  requireConfig();
  if (catalogCache) return catalogCache;
  const file = await ghGet('catalog.json');
  if (file?.data) catalogCache = await catalogConMigracion(file);
  else await ensureInit();
  return catalogCache;
}

async function ensureUsers() {
  requireConfig();
  if (usersCache) return usersCache;
  const file = await ghGet('users.json');
  if (file?.data) usersCache = file.data;
  else await ensureInit();
  return usersCache;
}

/* ------------------------------------------------------------------ sesión */

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    departmentId: user.departmentId,
  };
}

function currentSession() {
  if (!session) return null;
  if (!session.expires || session.expires < Date.now()) {
    session = null;
    storageRemove(SESSION_KEY);
    return null;
  }
  return session;
}

async function requireUser() {
  const active = currentSession();
  if (!active) throw new GhError(401, 'Inicia sesión.');
  const data = await ensureUsers();
  const user = data.users.find((u) => u.id === active.userId);
  if (!user) {
    session = null;
    storageRemove(SESSION_KEY);
    throw new GhError(401, 'La sesión ya no es válida.');
  }
  return user;
}

export async function login(username, password) {
  const data = await ensureUsers();
  const normalized = texto(username, 60).toLowerCase();
  const user = data.users.find((u) => u.username === normalized);
  if (!user || !(await verifyPassword(String(password ?? ''), user.password))) {
    throw new GhError(401, 'Usuario o contraseña incorrectos.');
  }
  session = { userId: user.id, expires: Date.now() + SESSION_MS };
  storageSet(SESSION_KEY, JSON.stringify(session));
  await ensureCatalog();
  return publicUser(user);
}

export function logout() {
  session = null;
  storageRemove(SESSION_KEY);
}

export async function getMe() {
  const user = await requireUser();
  const catalog = await ensureCatalog();
  const department = catalog.departments.find((d) => d.id === user.departmentId);
  return {
    user: { ...publicUser(user), departmentName: department?.name ?? null },
    departments: catalog.departments,
    today: todayMadrid(),
  };
}

export async function hasSession() {
  return Boolean(currentSession());
}

/* ------------------------------------------------------------------ conexión */

export async function connect({ owner, repo, branch = 'main', token }) {
  if (!texto(owner) || !texto(repo) || !texto(token)) {
    throw new GhError(400, 'Rellena el propietario, el repositorio y la clave.');
  }

  const previous = config;
  const next = {
    owner: texto(owner, 80),
    repo: texto(repo, 80),
    branch: texto(branch, 80) || 'main',
    token: String(token).trim(),
  };
  config = next;
  repoInfo = null;
  catalogCache = null;
  usersCache = null;
  monthCache.clear();

  try {
    const info = await ghRepo();
    repoInfo = info;
    if (!texto(branch)) next.branch = info.default_branch || 'main';
    await ensureInit();
    storageSet(CONFIG_KEY, JSON.stringify(next));
    return {
      owner: next.owner,
      repo: next.repo,
      branch: next.branch,
      initialized: true,
    };
  } catch (error) {
    config = previous;
    repoInfo = null;
    catalogCache = null;
    usersCache = null;
    throw error;
  }
}

export function getConfig() {
  return config
    ? { owner: config.owner, repo: config.repo, branch: config.branch, token: config.token }
    : null;
}

export function disconnect() {
  storageRemove(CONFIG_KEY);
  storageRemove(SESSION_KEY);
  config = null;
  repoInfo = null;
  catalogCache = null;
  usersCache = null;
  monthCache.clear();
  session = null;
}

/* ------------------------------------------------------------------ catálogo */

function sorted(array, key = 'order') {
  return [...array].sort((a, b) => (a[key] || 0) - (b[key] || 0));
}

export async function getCatalog(departmentId) {
  const catalog = await ensureCatalog();
  let department = null;
  if (departmentId) department = catalog.departments.find((d) => d.id === departmentId);
  if (!department) {
    const user = await requireUser();
    department = catalog.departments.find((d) => d.id === user.departmentId) || catalog.departments[0];
  }
  const categories = sorted(catalog.categories.filter((c) => c.departmentId === department.id));
  const articles = sorted(catalog.articles.filter((a) => a.departmentId === department.id && a.active));
  return {
    department,
    departments: catalog.departments,
    categories,
    articles,
    calendar: catalog.calendar,
  };
}

export async function getAdminCatalog(departmentId) {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  const catalog = await ensureCatalog();
  const department = catalog.departments.find((d) => d.id === departmentId) || catalog.departments[0];
  const categories = sorted(catalog.categories.filter((c) => c.departmentId === department.id)).map((c) => ({
    ...c,
    articles: catalog.articles.filter((a) => a.categoryId === c.id).length,
  }));
  const articles = sorted(catalog.articles.filter((a) => a.departmentId === department.id));
  return { department, departments: catalog.departments, categories, articles };
}

async function mutateCatalog(mutator, message) {
  for (let intento = 0; intento < 3; intento += 1) {
    const file = await ghGet('catalog.json');
    if (!file?.data) throw new GhError(500, 'No se encuentra el catálogo.');
    const data = file.data;
    const result = mutator(data);
    try {
      await ghPut('catalog.json', data, file.sha, message);
      catalogCache = data;
      return result;
    } catch (error) {
      if ((error.status === 409 || error.status === 422) && intento < 2) continue;
      throw error;
    }
  }
  throw new GhError(409, 'No se ha podido guardar el catálogo. Inténtalo de nuevo.');
}

function newId(prefix) {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  return `${prefix}-${Date.now().toString(36)}`;
}

export async function crearArticulo(body) {
  const departmentId = String(body.departmentId || '');
  const name = texto(body.name, 120);
  if (!name) throw new GhError(400, 'El nombre del artículo es obligatorio.');
  return mutateCatalog((catalog) => {
    const department = catalog.departments.find((d) => d.id === departmentId);
    if (!department) throw new GhError(400, 'Selecciona un departamento válido.');
    let categoryId = body.categoryId ? String(body.categoryId) : null;
    if (categoryId) {
      const category = catalog.categories.find((c) => c.id === categoryId && c.departmentId === departmentId);
      if (!category) throw new GhError(400, 'La categoría no pertenece al departamento.');
    } else {
      categoryId = null;
    }
    const order =
      catalog.articles
        .filter((a) => a.departmentId === departmentId)
        .reduce((max, a) => Math.max(max, a.order || 0), 0) + 1;
    const article = {
      id: newId('art'),
      departmentId,
      categoryId,
      name,
      stockText: texto(body.stockText, 60) || null,
      unidad: 'ud',
      unidadesPorCaja: normalizaUnidadesPorCaja(body.unidadesPorCaja),
      unidadesPorPaquete: normalizaUnidadesPorPaquete(body.unidadesPorPaquete),
      modoPedido: normalizaModoPedido(body.modoPedido),
      order,
      active: true,
    };
    catalog.articles.push(article);
    return article;
  }, 'Crear artículo');
}

export async function editarArticulo(id, body) {
  return mutateCatalog((catalog) => {
    const article = catalog.articles.find((a) => a.id === id);
    if (!article) throw new GhError(404, 'Artículo no encontrado.');
    if (body.name !== undefined) {
      const name = texto(body.name, 120);
      if (!name) throw new GhError(400, 'El nombre del artículo es obligatorio.');
      article.name = name;
    }
    if (body.stockText !== undefined) article.stockText = texto(body.stockText, 60) || null;
    if (body.unidadesPorCaja !== undefined) {
      article.unidadesPorCaja = normalizaUnidadesPorCaja(body.unidadesPorCaja);
    }
    if (body.unidadesPorPaquete !== undefined) {
      article.unidadesPorPaquete = normalizaUnidadesPorPaquete(body.unidadesPorPaquete);
    }
    if (body.modoPedido !== undefined) {
      article.modoPedido = normalizaModoPedido(body.modoPedido, article.modoPedido || 'ambos');
    }
    if (body.categoryId !== undefined) {
      const categoryId = body.categoryId ? String(body.categoryId) : null;
      if (categoryId) {
        const category = catalog.categories.find(
          (c) => c.id === categoryId && c.departmentId === article.departmentId,
        );
        if (!category) throw new GhError(400, 'La categoría no pertenece al departamento.');
      }
      article.categoryId = categoryId;
    }
    if (body.active !== undefined) article.active = Boolean(body.active);
    return article;
  }, 'Editar artículo');
}

export async function borrarArticulo(id) {
  return mutateCatalog((catalog) => {
    const index = catalog.articles.findIndex((a) => a.id === id);
    if (index === -1) throw new GhError(404, 'Artículo no encontrado.');
    catalog.articles.splice(index, 1);
    return true;
  }, 'Borrar artículo');
}

export async function crearCategoria(body) {
  const departmentId = String(body.departmentId || '');
  const name = texto(body.name, 60);
  if (!name) throw new GhError(400, 'El nombre de la categoría es obligatorio.');
  return mutateCatalog((catalog) => {
    const department = catalog.departments.find((d) => d.id === departmentId);
    if (!department) throw new GhError(400, 'Selecciona un departamento válido.');
    const order =
      catalog.categories
        .filter((c) => c.departmentId === departmentId)
        .reduce((max, c) => Math.max(max, c.order || 0), 0) + 1;
    const category = {
      id: newId('cat'),
      departmentId,
      name,
      order,
      color: normalizaColor(body.color, COLORES_CATEGORIA[(order - 1) % COLORES_CATEGORIA.length]),
    };
    catalog.categories.push(category);
    return category;
  }, 'Crear categoría');
}

export async function editarCategoria(id, body) {
  const name = texto(body.name, 60);
  if (!name) throw new GhError(400, 'El nombre de la categoría es obligatorio.');
  return mutateCatalog((catalog) => {
    const category = catalog.categories.find((c) => c.id === id);
    if (!category) throw new GhError(404, 'Categoría no encontrada.');
    category.name = name;
    if (body.color !== undefined) {
      category.color = normalizaColor(body.color, category.color || '#2f6b4f');
    }
    return category;
  }, 'Editar categoría');
}

export async function borrarCategoria(id) {
  return mutateCatalog((catalog) => {
    const category = catalog.categories.find((c) => c.id === id);
    if (!category) throw new GhError(404, 'Categoría no encontrada.');
    catalog.categories = catalog.categories.filter((c) => c.id !== id);
    for (const article of catalog.articles) {
      if (article.categoryId === id) article.categoryId = null;
    }
    return true;
  }, 'Borrar categoría');
}

export async function getNombresAdmin() {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  const catalog = await ensureCatalog();
  return gruposNombresSimilares(catalog);
}

export async function getAdminCalendario() {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  const catalog = await ensureCatalog();
  return { calendar: catalog.calendar };
}

export async function editarCalendario(date, working, note) {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  if (!isValidDate(date)) throw new GhError(400, 'La fecha no es válida.');
  return mutateCatalog((catalog) => {
    if (!catalog.calendar) catalog.calendar = { weekly: { serviceDays: [1, 2, 3, 4, 5] }, exceptions: {} };
    if (!catalog.calendar.exceptions) catalog.calendar.exceptions = {};
    catalog.calendar.exceptions[date] = { working: working === true, note: texto(note, 200) };
    return { calendar: catalog.calendar };
  }, 'Editar calendario de servicio');
}

export async function borrarCalendario(date) {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  if (!isValidDate(date)) throw new GhError(400, 'La fecha no es válida.');
  return mutateCatalog((catalog) => {
    if (catalog.calendar?.exceptions) delete catalog.calendar.exceptions[date];
    return { calendar: catalog.calendar };
  }, 'Borrar excepción de calendario');
}

export async function unificarNombres(ids, name) {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  const nombre = texto(name, 120);
  if (!nombre) throw new GhError(400, 'Escribe el nombre unificado.');
  const selected = new Set((Array.isArray(ids) ? ids : []).map(String));
  if (!selected.size) throw new GhError(400, 'Selecciona al menos un artículo.');

  return mutateCatalog((catalog) => {
    let count = 0;
    for (const article of catalog.articles) {
      if (!selected.has(article.id)) continue;
      article.name = nombre;
      count += 1;
    }
    if (!count) throw new GhError(404, 'No se han encontrado los artículos.');
    sincronizarFormatos(catalog);
    return { ok: true, count };
  }, 'Unificar nombres');
}

export async function mantenerVariantes(signature) {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  const firma = texto(signature, 2000);
  if (!firma) throw new GhError(400, 'No se ha identificado el grupo.');
  return mutateCatalog((catalog) => {
    if (!Array.isArray(catalog.nombresVariantes)) catalog.nombresVariantes = [];
    if (!catalog.nombresVariantes.includes(firma)) catalog.nombresVariantes.push(firma);
    return { ok: true, variantesMantenidas: catalog.nombresVariantes.length };
  }, 'Mantener variantes de nombre');
}

export async function restaurarVariantes() {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  return mutateCatalog((catalog) => {
    catalog.nombresVariantes = [];
    return { ok: true, variantesMantenidas: 0 };
  }, 'Restaurar variantes de nombre');
}

/* ------------------------------------------------------------------ usuarios */

export async function getUsersAdmin() {
  const user = await requireUser();
  if (user.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  const data = await ensureUsers();
  const catalog = await ensureCatalog();
  return {
    users: data.users.map((u) => ({
      ...publicUser(u),
      departmentName: u.departmentId
        ? catalog.departments.find((d) => d.id === u.departmentId)?.name ?? null
        : null,
    })),
    departments: catalog.departments,
  };
}

async function mutateUsers(mutator, message) {
  for (let intento = 0; intento < 3; intento += 1) {
    const file = await ghGet('users.json');
    if (!file?.data) throw new GhError(500, 'No se encuentra el archivo de usuarios.');
    const data = file.data;
    const result = mutator(data);
    try {
      await ghPut('users.json', data, file.sha, message);
      usersCache = data;
      return result;
    } catch (error) {
      if ((error.status === 409 || error.status === 422) && intento < 2) continue;
      throw error;
    }
  }
  throw new GhError(409, 'No se ha podido guardar el usuario. Inténtalo de nuevo.');
}

export async function crearUsuario(body) {
  const username = texto(body.username, 30).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) {
    throw new GhError(400, 'El usuario debe tener entre 3 y 30 caracteres válidos.');
  }
  const password = String(body.password ?? '');
  if (password.length < 6) throw new GhError(400, 'La contraseña debe tener al menos 6 caracteres.');
  const role = body.role === 'admin' ? 'admin' : 'department';
  const departmentId = role === 'department' ? String(body.departmentId ?? '') : null;
  const catalog = await ensureCatalog();
  if (role === 'department' && !catalog.departments.some((d) => d.id === departmentId)) {
    throw new GhError(400, 'Selecciona un departamento para el usuario.');
  }
  const passwordData = await hashPassword(password);
  const current = await requireUser();
  if (current.role !== 'admin') throw new GhError(403, 'No tienes permiso.');

  return mutateUsers((data) => {
    if (data.users.some((u) => u.username === username)) {
      throw new GhError(409, 'Ya existe un usuario con ese nombre.');
    }
    const user = {
      id: newId('user'),
      username,
      name: texto(body.name, 80) || username,
      role,
      departmentId,
      password: passwordData,
    };
    data.users.push(user);
    return publicUser(user);
  }, 'Crear usuario');
}

export async function editarUsuario(id, body) {
  const current = await requireUser();
  if (current.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  const catalog = await ensureCatalog();
  const nextRole = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'department') : null;
  let passwordData = null;
  if (body.password) {
    if (String(body.password).length < 6) throw new GhError(400, 'La contraseña debe tener al menos 6 caracteres.');
    passwordData = await hashPassword(String(body.password));
  }

  return mutateUsers((data) => {
    const user = data.users.find((u) => u.id === id);
    if (!user) throw new GhError(404, 'Usuario no encontrado.');
    if (body.username !== undefined) {
      const username = texto(body.username, 30).toLowerCase();
      if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) throw new GhError(400, 'Nombre de usuario no válido.');
      if (data.users.some((u) => u.id !== id && u.username === username)) {
        throw new GhError(409, 'Ya existe un usuario con ese nombre.');
      }
      user.username = username;
    }
    if (body.name !== undefined) user.name = texto(body.name, 80) || user.username;

    if (nextRole !== null) {
      if (user.role === 'admin' && nextRole !== 'admin') {
        if (data.users.filter((u) => u.role === 'admin').length <= 1) {
          throw new GhError(400, 'Debe existir al menos un usuario de economato.');
        }
        if (user.id === current.id) throw new GhError(400, 'No puedes quitarte el rol de economato.');
      }
      user.role = nextRole;
      if (nextRole === 'admin') user.departmentId = null;
    }

    if (body.departmentId !== undefined && user.role === 'department') {
      const departmentId = String(body.departmentId ?? '');
      if (!catalog.departments.some((d) => d.id === departmentId)) {
        throw new GhError(400, 'Departamento no válido.');
      }
      user.departmentId = departmentId;
    }
    if (user.role === 'department' && !catalog.departments.some((d) => d.id === user.departmentId)) {
      throw new GhError(400, 'El usuario necesita un departamento válido.');
    }
    if (passwordData) user.password = passwordData;
    return publicUser(user);
  }, 'Editar usuario');
}

export async function borrarUsuario(id) {
  const current = await requireUser();
  if (current.role !== 'admin') throw new GhError(403, 'No tienes permiso.');
  return mutateUsers((data) => {
    const user = data.users.find((u) => u.id === id);
    if (!user) throw new GhError(404, 'Usuario no encontrado.');
    if (user.id === current.id) throw new GhError(400, 'No puedes borrar tu propio usuario.');
    if (user.role === 'admin' && data.users.filter((u) => u.role === 'admin').length <= 1) {
      throw new GhError(400, 'Debe existir al menos un usuario de economato.');
    }
    data.users = data.users.filter((u) => u.id !== id);
    return true;
  }, 'Borrar usuario');
}

/* ------------------------------------------------------------------ pedidos */

function monthPath(departmentId, month) {
  return `orders/${month}/${departmentId}.json`;
}

function orderTotals(order) {
  return {
    lineas: order.items.length,
    cajas: order.items.reduce((n, i) => n + (i.cajas || 0), 0),
    paquetes: order.items.reduce((n, i) => n + (i.paquetes || 0), 0),
    unidades: order.items.reduce((n, i) => n + (i.unidades || 0), 0),
  };
}

function withMeta(order, catalog) {
  return {
    ...order,
    departmentName: catalog.departments.find((d) => d.id === order.departmentId)?.name ?? order.departmentId,
    totals: orderTotals(order),
  };
}

async function loadMonth(departmentId, month, { force = false } = {}) {
  const key = `${month}/${departmentId}`;
  const cached = monthCache.get(key);
  if (!force && cached && Date.now() - cached.at < MONTH_CACHE_MS) return cached.data;
  const file = await ghGet(monthPath(departmentId, month));
  const data =
    file?.data ?? { version: 1, departmentId, month, orders: [] };
  monthCache.set(key, { data, at: Date.now(), sha: file?.sha });
  return data;
}

function buildItems(rawItems, active, categories, previous, departmentId, sumarRepetidos = false) {
  const chosen = new Map();
  for (const raw of Array.isArray(rawItems) ? rawItems : []) {
    const articleId = String(raw?.articleId ?? '');
    const cajas = entero(raw?.cajas);
    const paquetes = entero(raw?.paquetes);
    const unidades = entero(raw?.unidades);
    const note = texto(raw?.note, 200);
    if (cajas + paquetes + unidades <= 0) continue;

    const manualName = texto(raw?.name, 120);
    const isManual = Boolean(raw?.custom) || articleId.startsWith('manual-');
    if (isManual) {
      if (!manualName) continue;
      const id = articleId.startsWith('manual-')
        ? articleId.slice(0, 90)
        : `manual-${slugify(manualName).slice(0, 50)}`;
      chosen.set(id, {
        articleId: id,
        name: manualName,
        categoryId: null,
        category: 'Añadidos manualmente',
        categoryColor: null,
        stockText: null,
        unidad: 'ud',
        unidadesPorCaja: null,
        unidadesPorPaquete: null,
        modoPedido: 'ambos',
        note: note || null,
        cajas,
        paquetes,
        unidades,
        custom: true,
      });
      continue;
    }

    if (!articleId) continue;
    const article = active.get(articleId);
    if (article) {
      const category = article.categoryId ? categories.get(article.categoryId) : null;
      chosen.set(articleId, {
        articleId,
        name: article.name,
        categoryId: article.categoryId,
        category: category?.name ?? null,
        categoryColor: category?.color ?? null,
        stockText: article.stockText,
        unidad: article.unidad,
        unidadesPorCaja: article.unidadesPorCaja ?? null,
        unidadesPorPaquete: article.unidadesPorPaquete ?? null,
        modoPedido: article.modoPedido || 'ambos',
        note: note || null,
        cajas,
        paquetes,
        unidades,
      });
    } else if (previous.has(articleId)) {
      chosen.set(articleId, { ...previous.get(articleId), note: note || null, cajas, paquetes, unidades });
    }
  }

  const items = [...chosen.values()].sort((a, b) => {
    const oa = active.get(a.articleId)?.order ?? (a.custom ? 200000 : 100000);
    const ob = active.get(b.articleId)?.order ?? (b.custom ? 200000 : 100000);
    return oa - ob || collator.compare(a.name, b.name);
  });
  return sumarRepetidos ? agruparPorNombre(items) : items;
}

function enriquecerPedido(order, catalog) {
  const articles = new Map(catalog.articles.map((a) => [a.id, a]));
  const categories = new Map(catalog.categories.map((c) => [c.id, c]));
  const department = catalog.departments.find((d) => d.id === order.departmentId);
  let items = (order.items || []).map((item) => {
    const article = articles.get(item.articleId);
    const category = article?.categoryId ? categories.get(article.categoryId) : null;
    return {
      ...item,
      unidadesPorCaja: item.unidadesPorCaja ?? article?.unidadesPorCaja ?? null,
      unidadesPorPaquete: item.unidadesPorPaquete ?? article?.unidadesPorPaquete ?? null,
      modoPedido: item.modoPedido || article?.modoPedido || 'ambos',
      categoryColor: item.categoryColor ?? category?.color ?? null,
    };
  });
  if (department?.sumarRepetidos) items = agruparPorNombre(items);
  return { ...order, items };
}

export async function getOrders(fecha, departmentFilter = 'todos') {
  const user = await requireUser();
  if (!isValidDate(fecha)) throw new GhError(400, 'La fecha no es válida.');
  const catalog = await ensureCatalog();
  let departmentIds;
  if (user.role !== 'admin') {
    departmentIds = [user.departmentId];
  } else if (departmentFilter && departmentFilter !== 'todos' && departmentFilter !== 'all') {
    departmentIds = [departmentFilter];
  } else {
    departmentIds = catalog.departments.map((d) => d.id);
  }
  const month = monthOf(fecha);
  const files = await Promise.all(departmentIds.map((d) => loadMonth(d, month, { force: true })));
  const orders = [];
  for (const data of files) {
    for (const order of data.orders || []) {
      if (order.date === fecha) orders.push(withMeta(enriquecerPedido(order, catalog), catalog));
    }
  }
  const orderIndex = new Map(catalog.departments.map((d, i) => [d.id, i]));
  orders.sort((a, b) => (orderIndex.get(a.departmentId) ?? 99) - (orderIndex.get(b.departmentId) ?? 99));
  return {
    fecha,
    departments: catalog.departments,
    orders,
  };
}

export async function saveOrder(departmentId, fecha, body) {
  const user = await requireUser();
  if (user.role !== 'admin' && user.departmentId !== departmentId) {
    throw new GhError(403, 'No puedes guardar pedidos de otro departamento.');
  }
  if (!isValidDate(fecha)) throw new GhError(400, 'La fecha no es válida.');
  const catalog = await ensureCatalog();
  const department = catalog.departments.find((d) => d.id === departmentId);
  if (!department) throw new GhError(404, 'El departamento no existe.');
  const vaciando = !Array.isArray(body?.items) || body.items.length === 0;
  if (user.role !== 'admin' && !vaciando && !puedePedir(fecha, catalog.calendar)) {
    const proximo = proximoDiaPedido(fecha, catalog.calendar);
    const exception = catalog.calendar?.exceptions?.[fecha];
    const reason =
      exception && !exception.working
        ? `Economato no trabaja ese día.${exception.note ? ` ${exception.note}` : ''}`
        : `El día siguiente economato no trabaja.`;
    throw new GhError(
      403,
      `No se puede hacer un pedido el ${fecha}: ${reason}${proximo ? ` Próximo día disponible: ${proximo}.` : ''}`,
    );
  }

  const active = new Map(
    catalog.articles.filter((a) => a.departmentId === departmentId && a.active).map((a) => [a.id, a]),
  );
  const categories = new Map(
    catalog.categories.filter((c) => c.departmentId === departmentId).map((c) => [c.id, c]),
  );
  const requestedBy = texto(body?.requestedBy, 80);
  const notes = texto(body?.notes, 500);
  const month = monthOf(fecha);
  const path = monthPath(departmentId, month);

  for (let intento = 0; intento < 3; intento += 1) {
    const file = await ghGet(path);
    const data = file?.data ?? { version: 1, departmentId, month, orders: [] };
    const existing = (data.orders || []).find((o) => o.date === fecha);
    const previous = new Map((existing?.items || []).map((i) => [i.articleId, i]));
    const items = buildItems(body?.items, active, categories, previous, departmentId, department.sumarRepetidos);
    const now = new Date().toISOString();

    if (!items.length) {
      if (!existing) return { ok: true, order: null, deleted: false };
      data.orders = data.orders.filter((o) => o.date !== fecha);
      try {
        await ghPut(path, data, file?.sha, `Vaciar pedido ${departmentId} ${fecha}`);
        monthCache.set(`${month}/${departmentId}`, { data, at: Date.now() });
        return { ok: true, order: null, deleted: true };
      } catch (error) {
        if ((error.status === 409 || error.status === 422) && intento < 2) continue;
        throw error;
      }
    }

    const order = {
      id: `${departmentId}-${fecha}`,
      date: fecha,
      departmentId,
      requestedBy,
      notes,
      createdAt: existing?.createdAt || now,
      createdBy: existing?.createdBy || user.username,
      updatedAt: now,
      updatedBy: user.username,
      items,
    };
    data.orders = [...(data.orders || []).filter((o) => o.date !== fecha), order].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    data.departmentId = departmentId;
    data.month = month;
    data.version = 1;

    try {
      await ghPut(path, data, file?.sha, `Pedido ${department.name} ${fecha}`);
      monthCache.set(`${month}/${departmentId}`, { data, at: Date.now() });
      return { ok: true, order: withMeta(order, catalog) };
    } catch (error) {
      if ((error.status === 409 || error.status === 422) && intento < 2) continue;
      throw error;
    }
  }
  throw new GhError(409, 'No se ha podido guardar el pedido. Inténtalo de nuevo.');
}

/* ------------------------------------------------------------------ resumen */

export async function getResumen(mes, departmentFilter = 'todos') {
  if (!isValidMonth(mes)) throw new GhError(400, 'El mes no es válido.');
  const user = await requireUser();
  const catalog = await ensureCatalog();
  let departmentIds;
  if (user.role !== 'admin') {
    departmentIds = [user.departmentId];
  } else if (departmentFilter && departmentFilter !== 'todos' && departmentFilter !== 'all') {
    if (!catalog.departments.some((d) => d.id === departmentFilter)) {
      throw new GhError(404, 'Departamento no encontrado.');
    }
    departmentIds = [departmentFilter];
  } else {
    departmentIds = catalog.departments.map((d) => d.id);
  }

  const files = await Promise.all(departmentIds.map((d) => loadMonth(d, mes, { force: true })));
  const orders = [];
  for (const data of files) {
    for (const order of data.orders || []) orders.push({ ...order, departmentId: data.departmentId });
  }

  const deptIndex = new Map(catalog.departments.map((d, i) => [d.id, i]));
  const deptSuma = new Map(catalog.departments.map((d) => [d.id, Boolean(d.sumarRepetidos)]));
  const catIndex = new Map();
  for (const d of catalog.departments) {
    sorted(catalog.categories.filter((c) => c.departmentId === d.id)).forEach((c, i) =>
      catIndex.set(`${d.id}|${c.name}`, i),
    );
  }

  const deptAgg = new Map();
  const artAgg = new Map();

  for (const order of orders) {
    const deptName = catalog.departments.find((d) => d.id === order.departmentId)?.name ?? order.departmentId;
    const d = deptAgg.get(order.departmentId) || {
      id: order.departmentId,
      name: deptName,
      sumarRepetidos: Boolean(catalog.departments.find((x) => x.id === order.departmentId)?.sumarRepetidos),
      pedidos: 0,
      lineas: 0,
      cajas: 0,
      paquetes: 0,
      unidades: 0,
    };
    d.pedidos += 1;
    for (const item of order.items) {
      d.lineas += 1;
      d.cajas += item.cajas || 0;
      d.paquetes += item.paquetes || 0;
      d.unidades += item.unidades || 0;
      const key = deptSuma.get(order.departmentId)
        ? `${order.departmentId}|${normalizarNombre(item.name)}`
        : `${order.departmentId}|${item.articleId}|${item.name}`;
      const agg = artAgg.get(key) || {
        articleId: item.articleId,
        departmentId: order.departmentId,
        departmentName: deptName,
        name: item.name,
        category: item.category || null,
        cajas: 0,
        paquetes: 0,
        unidades: 0,
        pedidos: new Set(),
      };
      agg.cajas += item.cajas || 0;
      agg.paquetes += item.paquetes || 0;
      agg.unidades += item.unidades || 0;
      agg.pedidos.add(order.id || `${order.departmentId}-${order.date}`);
      artAgg.set(key, agg);
    }
    deptAgg.set(order.departmentId, d);
  }

  const departamentos = [...deptAgg.values()].sort(
    (a, b) => (deptIndex.get(a.id) ?? 99) - (deptIndex.get(b.id) ?? 99),
  );
  const articulos = [...artAgg.values()]
    .map((a) => ({ ...a, pedidos: a.pedidos.size }))
    .sort((a, b) => {
      const da = deptIndex.get(a.departmentId) ?? 99;
      const db = deptIndex.get(b.departmentId) ?? 99;
      if (da !== db) return da - db;
      const ca = catIndex.get(`${a.departmentId}|${a.category}`) ?? 999;
      const cb = catIndex.get(`${b.departmentId}|${b.category}`) ?? 999;
      if (ca !== cb) return ca - cb;
      return collator.compare(a.name, b.name);
    });

  orders.sort((a, b) => {
    const d = (deptIndex.get(a.departmentId) ?? 99) - (deptIndex.get(b.departmentId) ?? 99);
    return d || a.date.localeCompare(b.date);
  });

  return {
    mes,
    departamentos,
    articulos,
    totales: {
      pedidos: orders.length,
      lineas: departamentos.reduce((n, d) => n + d.lineas, 0),
      cajas: departamentos.reduce((n, d) => n + d.cajas, 0),
      paquetes: departamentos.reduce((n, d) => n + (d.paquetes || 0), 0),
      unidades: departamentos.reduce((n, d) => n + d.unidades, 0),
      articulos: articulos.length,
    },
    pedidos: orders,
  };
}

export async function getResumenCsv(mes, departmentFilter = 'todos') {
  const data = await getResumen(mes, departmentFilter);
  const cell = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const lines = [
    ['Fecha', 'Departamento', 'Categoría', 'Producto', 'Stock teórico', 'Cajas', 'Paquetes', 'Unidades', 'Total uds', 'Nota artículo', 'Notas pedido']
      .map(cell)
      .join(';'),
  ];
  for (const order of data.pedidos) {
    const department = data.departamentos.find((d) => d.id === order.departmentId);
    const items = department?.sumarRepetidos ? agruparPorNombre(order.items) : order.items;
    for (const item of items) {
      const factorCaja = Number(item.unidadesPorCaja) || 0;
      const factorPaquete = Number(item.unidadesPorPaquete) || 0;
      const totalUds =
        (item.cajas || 0) * factorCaja +
        (item.paquetes || 0) * factorPaquete +
        (item.unidades || 0);
      lines.push(
        [
          order.date,
          data.departamentos.find((d) => d.id === order.departmentId)?.name ?? order.departmentId,
          item.category || '',
          item.name,
          item.stockText || '',
          item.cajas || 0,
          item.paquetes || 0,
          item.unidades || 0,
          totalUds || '',
          item.note || '',
          order.notes || '',
        ]
          .map(cell)
          .join(';'),
      );
    }
  }
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

