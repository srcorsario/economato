import crypto from 'node:crypto';
import { getState, persist } from './db.js';
import {
  clearSessionCookie,
  createSession,
  destroySession,
  hashPassword,
  publicUser,
  requireAdmin,
  requireUser,
  sessionCookie,
  verifyPassword,
} from './auth.js';
import { collator, entero, HttpError, isValidDate, json, slugify, texto, todayMadrid } from './util.js';
import { resumenMensual } from './resumen.js';
import { agruparPorNombre, enriquecerPedido, gruposNombresSimilares, normalizarNombre, sincronizarFormatos } from './catalogo.js';
import { puedePedir, proximoDiaPedido } from './calendario.js';

const loginAttempts = new Map();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60 * 1000;
const BLOCK_MS = 5 * 60 * 1000;

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new HttpError(413, 'La petición es demasiado grande.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'El contenido enviado no es válido.');
  }
}

function loginKey(req, username) {
  return `${req.socket.remoteAddress || '?'}|${username}`;
}

function checkBlock(req, username) {
  const entry = loginAttempts.get(loginKey(req, username));
  if (!entry) return;
  if (entry.blockedUntil && entry.blockedUntil > Date.now()) {
    const mins = Math.ceil((entry.blockedUntil - Date.now()) / 60000);
    throw new HttpError(429, `Demasiados intentos fallidos. Prueba de nuevo en ${mins} min.`);
  }
  if (entry.blockedUntil && entry.blockedUntil <= Date.now()) loginAttempts.delete(loginKey(req, username));
}

function registerFailure(req, username) {
  const key = loginKey(req, username);
  const entry = loginAttempts.get(key) || { count: 0, first: Date.now(), blockedUntil: 0 };
  if (Date.now() - entry.first > WINDOW_MS) {
    entry.count = 0;
    entry.first = Date.now();
  }
  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.blockedUntil = Date.now() + BLOCK_MS;
    entry.count = 0;
  }
  loginAttempts.set(key, entry);
}

function clearFailures(req, username) {
  loginAttempts.delete(loginKey(req, username));
}

function departmentOf(id) {
  return getState().departments.find((d) => d.id === id) || null;
}

function departmentName(id) {
  return departmentOf(id)?.name || id;
}

function totalsOf(order) {
  return {
    lineas: order.items.length,
    cajas: order.items.reduce((n, i) => n + (i.cajas || 0), 0),
    paquetes: order.items.reduce((n, i) => n + (i.paquetes || 0), 0),
    unidades: order.items.reduce((n, i) => n + (i.unidades || 0), 0),
  };
}

function withMeta(order) {
  return {
    ...order,
    departmentName: departmentName(order.departmentId),
    totals: totalsOf(order),
  };
}

function assertDepartmentAccess(user, departmentId) {
  if (!departmentOf(departmentId)) throw new HttpError(404, 'El departamento no existe.');
  if (user.role !== 'admin' && user.departmentId !== departmentId) {
    throw new HttpError(403, 'No puedes acceder a los pedidos de otro departamento.');
  }
}

function newId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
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

function normalizaUsuario(value) {
  return String(value ?? '').trim().toLowerCase();
}

function validUsername(username) {
  return /^[a-z0-9][a-z0-9._-]{2,29}$/.test(username);
}

function catalogFor(user, requestedDepartment) {
  const state = getState();
  let department = null;
  if (user.role === 'admin') {
    department = requestedDepartment ? departmentOf(requestedDepartment) : state.departments[0];
  } else {
    department = departmentOf(user.departmentId);
  }
  if (!department) throw new HttpError(404, 'Departamento no encontrado.');

  const categories = state.categories
    .filter((c) => c.departmentId === department.id)
    .sort((a, b) => a.order - b.order);
  const articles = state.articles
    .filter((a) => a.departmentId === department.id && a.active)
    .sort((a, b) => a.order - b.order);

  return {
    department,
    departments: state.departments,
    categories,
    articles,
    calendar: state.calendar,
  };
}

async function handleLogin(req, res) {
  const body = await readJson(req);
  const username = normalizaUsuario(body.username);
  const password = String(body.password ?? '');

  checkBlock(req, username);

  const user = getState().users.find((u) => u.username === username);
  if (!user || !password || !verifyPassword(password, user.passwordHash)) {
    registerFailure(req, username);
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  }

  clearFailures(req, username);
  const token = createSession(user.id);
  res.setHeader('Set-Cookie', sessionCookie(token));
  json(res, 200, { user: publicUser(user) });
}

function handleLogout(req, res) {
  destroySession(req);
  res.setHeader('Set-Cookie', clearSessionCookie());
  json(res, 200, { ok: true });
}

function handleMe(req, res) {
  const user = requireUser(req);
  const state = getState();
  const department = user.departmentId ? departmentOf(user.departmentId) : null;
  json(res, 200, {
    user: { ...publicUser(user), departmentName: department?.name ?? null },
    departments: state.departments,
    today: todayMadrid(),
  });
}

function handleCatalogo(req, res, url) {
  const user = requireUser(req);
  json(res, 200, catalogFor(user, url.searchParams.get('departamento')));
}

function handlePedidosDia(req, res, url) {
  const user = requireUser(req);
  const fecha = url.searchParams.get('fecha') || todayMadrid();
  if (!isValidDate(fecha)) throw new HttpError(400, 'La fecha no es válida.');
  const filter = url.searchParams.get('departamento') || 'todos';
  const state = getState();

  if (user.role !== 'admin' && filter !== 'todos' && filter !== user.departmentId) {
    throw new HttpError(403, 'No puedes consultar otro departamento.');
  }

  let orders = state.orders.filter((o) => o.date === fecha);
  if (user.role !== 'admin') {
    orders = orders.filter((o) => o.departmentId === user.departmentId);
  } else if (filter !== 'todos' && filter !== 'all') {
    orders = orders.filter((o) => o.departmentId === filter);
  }

  const orderIndex = new Map(state.departments.map((d, i) => [d.id, i]));
  orders.sort((a, b) => (orderIndex.get(a.departmentId) ?? 99) - (orderIndex.get(b.departmentId) ?? 99));

  json(res, 200, {
    fecha,
    departments: state.departments,
    orders: orders.map((order) => withMeta(enriquecerPedido(order, state))),
  });
}

async function handleGuardarPedido(req, res, departmentId, fecha) {
  const user = requireUser(req);
  assertDepartmentAccess(user, departmentId);
  if (!isValidDate(fecha)) throw new HttpError(400, 'La fecha no es válida.');

  const body = await readJson(req);
  const state = getState();
  const vaciando = !Array.isArray(body.items) || body.items.length === 0;
  if (user.role !== 'admin' && !vaciando && !puedePedir(fecha, state.calendar)) {
    const proximo = proximoDiaPedido(fecha, state.calendar);
    const exception = state.calendar.exceptions?.[fecha];
    const reason =
      exception && !exception.working
        ? `Economato no trabaja ese día.${exception.note ? ` ${exception.note}` : ''}`
        : `El día siguiente economato no trabaja.`;
    throw new HttpError(
      403,
      `No se puede hacer un pedido el ${fecha}: ${reason}${proximo ? ` Próximo día disponible: ${proximo}.` : ''}`,
    );
  }
  const department = departmentOf(departmentId);
  const categories = new Map(
    state.categories.filter((c) => c.departmentId === departmentId).map((c) => [c.id, c]),
  );
  const active = new Map(
    state.articles
      .filter((a) => a.departmentId === departmentId && a.active)
      .map((a) => [a.id, a]),
  );
  const existing = state.orders.find((o) => o.date === fecha && o.departmentId === departmentId);
  const previous = new Map((existing?.items || []).map((i) => [i.articleId, i]));

  const chosen = new Map();
  const requestedBy = texto(body?.requestedBy, 80);
  const orderNotes = texto(body?.notes, 500);
  const rawItems = Array.isArray(body.items) ? body.items : [];
  for (const raw of rawItems) {
    const articleId = String(raw?.articleId ?? '');
    const cajas = entero(raw?.cajas, { max: 9999 });
    const paquetes = entero(raw?.paquetes, { max: 9999 });
    const unidades = entero(raw?.unidades, { max: 9999 });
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
      // Artículos ocultos o descatalogados: se conservan si ya estaban en el pedido.
      chosen.set(articleId, { ...previous.get(articleId), note: note || null, cajas, paquetes, unidades });
    }
  }

  const items = [...chosen.values()].sort((a, b) => {
    const oa = active.get(a.articleId)?.order ?? (a.custom ? 200000 : 100000);
    const ob = active.get(b.articleId)?.order ?? (b.custom ? 200000 : 100000);
    return oa - ob || collator.compare(a.name, b.name);
  });
  const finalItems = department?.sumarRepetidos ? agruparPorNombre(items) : items;

  if (!finalItems.length) {
    if (existing) {
      state.orders = state.orders.filter((o) => o !== existing);
      persist();
      return json(res, 200, { ok: true, order: null, deleted: true });
    }
    return json(res, 200, { ok: true, order: null, deleted: false });
  }

  const now = new Date().toISOString();
  let order;
  if (existing) {
    existing.items = finalItems;
    existing.requestedBy = requestedBy;
    existing.notes = orderNotes;
    existing.updatedAt = now;
    existing.updatedBy = user.username;
    order = existing;
  } else {
    order = {
      id: newId('pedido'),
      date: fecha,
      departmentId,
      requestedBy,
      notes: orderNotes,
      createdAt: now,
      createdBy: user.username,
      updatedAt: now,
      updatedBy: user.username,
      items: finalItems,
    };
    state.orders.push(order);
  }

  persist();
  json(res, 200, { ok: true, order: withMeta(order) });
}

function handleResumen(req, res, url) {
  const user = requireUser(req);
  const mes = url.searchParams.get('mes') || todayMadrid().slice(0, 7);
  const departamento = url.searchParams.get('departamento') || 'todos';
  const data = resumenMensual({ mes, departamento, user });
  json(res, 200, {
    mes: data.mes,
    departamentos: data.departamentos,
    articulos: data.articulos,
    totales: data.totales,
    pedidos: data.pedidos.map((order) => ({
      id: order.id,
      date: order.date,
      departmentId: order.departmentId,
      departmentName: departmentName(order.departmentId),
      requestedBy: order.requestedBy || '',
      notes: order.notes || '',
      updatedAt: order.updatedAt || null,
      ...totalsOf(order),
    })),
  });
}

function handleResumenCsv(req, res, url) {
  const user = requireUser(req);
  const mes = url.searchParams.get('mes') || todayMadrid().slice(0, 7);
  const departamento = url.searchParams.get('departamento') || 'todos';
  const data = resumenMensual({ mes, departamento, user });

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

  const body = `\ufeff${lines.join('\r\n')}\r\n`;
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="pedidos-${mes}.csv"`,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function handleAdminCatalogo(req, res, url) {
  requireAdmin(req);
  const state = getState();
  const department = departmentOf(url.searchParams.get('departamento')) || state.departments[0];
  const categories = state.categories
    .filter((c) => c.departmentId === department.id)
    .sort((a, b) => a.order - b.order)
    .map((c) => ({ ...c, articles: state.articles.filter((a) => a.categoryId === c.id).length }));
  const articles = state.articles
    .filter((a) => a.departmentId === department.id)
    .sort((a, b) => a.order - b.order);

  json(res, 200, { department, departments: state.departments, categories, articles });
}

function handleAdminNombres(req, res) {
  requireAdmin(req);
  json(res, 200, gruposNombresSimilares(getState()));
}

function handleAdminCalendario(req, res) {
  requireAdmin(req);
  json(res, 200, { calendar: getState().calendar });
}

async function handleEditarCalendario(req, res) {
  requireAdmin(req);
  const body = await readJson(req);
  const date = String(body.date || '');
  if (!isValidDate(date)) throw new HttpError(400, 'La fecha no es válida.');
  const state = getState();
  state.calendar.exceptions[date] = {
    working: body.working === true,
    note: texto(body.note, 200),
  };
  persist();
  json(res, 200, { calendar: state.calendar });
}

function handleBorrarCalendario(req, res, date) {
  requireAdmin(req);
  if (!isValidDate(date)) throw new HttpError(400, 'La fecha no es válida.');
  const state = getState();
  delete state.calendar.exceptions[date];
  persist();
  json(res, 200, { calendar: state.calendar });
}

async function handleUnificarNombres(req, res) {
  requireAdmin(req);
  const body = await readJson(req);
  const name = texto(body.name, 120);
  if (!name) throw new HttpError(400, 'Escribe el nombre unificado.');
  const ids = new Set((Array.isArray(body.ids) ? body.ids : []).map(String));
  if (!ids.size) throw new HttpError(400, 'Selecciona al menos un artículo.');

  const state = getState();
  let count = 0;
  for (const article of state.articles) {
    if (!ids.has(article.id)) continue;
    article.name = name;
    count += 1;
  }
  if (!count) throw new HttpError(404, 'No se han encontrado los artículos.');
  const formatos = sincronizarFormatos(state);
  persist();
  json(res, 200, { ok: true, count, formatos });
}

async function handleMantenerVariantes(req, res) {
  requireAdmin(req);
  const body = await readJson(req);
  const signature = texto(body.signature, 2000);
  if (!signature) throw new HttpError(400, 'No se ha identificado el grupo.');
  const state = getState();
  if (!Array.isArray(state.nombresVariantes)) state.nombresVariantes = [];
  if (!state.nombresVariantes.includes(signature)) state.nombresVariantes.push(signature);
  persist();
  json(res, 200, { ok: true, variantesMantenidas: state.nombresVariantes.length });
}

function handleRestaurarVariantes(req, res) {
  requireAdmin(req);
  const state = getState();
  state.nombresVariantes = [];
  persist();
  json(res, 200, { ok: true, variantesMantenidas: 0 });
}

async function handleCrearArticulo(req, res) {
  requireAdmin(req);
  const body = await readJson(req);
  const state = getState();
  const department = departmentOf(body.departmentId);
  if (!department) throw new HttpError(400, 'Selecciona un departamento válido.');
  const name = texto(body.name, 120);
  if (!name) throw new HttpError(400, 'El nombre del artículo es obligatorio.');

  let categoryId = body.categoryId ? String(body.categoryId) : null;
  if (categoryId) {
    const category = state.categories.find((c) => c.id === categoryId && c.departmentId === department.id);
    if (!category) throw new HttpError(400, 'La categoría no pertenece al departamento.');
  }

  const order = state.articles
    .filter((a) => a.departmentId === department.id)
    .reduce((max, a) => Math.max(max, a.order || 0), 0) + 1;

  const article = {
    id: newId('art'),
    departmentId: department.id,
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
  state.articles.push(article);
  persist();
  json(res, 201, { article });
}

async function handleEditarArticulo(req, res, id) {
  requireAdmin(req);
  const body = await readJson(req);
  const state = getState();
  const article = state.articles.find((a) => a.id === id);
  if (!article) throw new HttpError(404, 'Artículo no encontrado.');

  if (body.name !== undefined) {
    const name = texto(body.name, 120);
    if (!name) throw new HttpError(400, 'El nombre del artículo es obligatorio.');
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
      const category = state.categories.find(
        (c) => c.id === categoryId && c.departmentId === article.departmentId,
      );
      if (!category) throw new HttpError(400, 'La categoría no pertenece al departamento.');
    }
    article.categoryId = categoryId;
  }
  if (body.active !== undefined) article.active = Boolean(body.active);

  persist();
  json(res, 200, { article });
}

function handleBorrarArticulo(req, res, id) {
  requireAdmin(req);
  const state = getState();
  const index = state.articles.findIndex((a) => a.id === id);
  if (index === -1) throw new HttpError(404, 'Artículo no encontrado.');
  state.articles.splice(index, 1);
  persist();
  json(res, 200, { ok: true });
}

async function handleCrearCategoria(req, res) {
  requireAdmin(req);
  const body = await readJson(req);
  const state = getState();
  const department = departmentOf(body.departmentId);
  if (!department) throw new HttpError(400, 'Selecciona un departamento válido.');
  const name = texto(body.name, 60);
  if (!name) throw new HttpError(400, 'El nombre de la categoría es obligatorio.');

  const order =
    state.categories
      .filter((c) => c.departmentId === department.id)
      .reduce((max, c) => Math.max(max, c.order || 0), 0) + 1;

  const category = {
    id: newId('cat'),
    departmentId: department.id,
    name,
    order,
    color: normalizaColor(body.color, COLORES_CATEGORIA[(order - 1) % COLORES_CATEGORIA.length]),
  };
  state.categories.push(category);
  persist();
  json(res, 201, { category });
}

async function handleEditarCategoria(req, res, id) {
  requireAdmin(req);
  const body = await readJson(req);
  const state = getState();
  const category = state.categories.find((c) => c.id === id);
  if (!category) throw new HttpError(404, 'Categoría no encontrada.');
  const name = texto(body.name, 60);
  if (!name) throw new HttpError(400, 'El nombre de la categoría es obligatorio.');
  category.name = name;
  if (body.color !== undefined) {
    category.color = normalizaColor(body.color, category.color || '#2f6b4f');
  }
  persist();
  json(res, 200, { category });
}

function handleBorrarCategoria(req, res, id) {
  requireAdmin(req);
  const state = getState();
  const category = state.categories.find((c) => c.id === id);
  if (!category) throw new HttpError(404, 'Categoría no encontrada.');
  state.categories = state.categories.filter((c) => c.id !== id);
  for (const article of state.articles) {
    if (article.categoryId === id) article.categoryId = null;
  }
  persist();
  json(res, 200, { ok: true });
}

function handleUsuarios(req, res) {
  requireAdmin(req);
  const state = getState();
  const users = state.users.map((u) => ({
    ...publicUser(u),
    departmentName: u.departmentId ? departmentOf(u.departmentId)?.name ?? null : null,
  }));
  json(res, 200, { users, departments: state.departments });
}

async function handleCrearUsuario(req, res) {
  requireAdmin(req);
  const body = await readJson(req);
  const state = getState();
  const username = normalizaUsuario(body.username);
  if (!validUsername(username)) {
    throw new HttpError(400, 'El usuario debe tener entre 3 y 30 caracteres (letras, números, punto, guion o guion bajo).');
  }
  if (state.users.some((u) => u.username === username)) {
    throw new HttpError(409, 'Ya existe un usuario con ese nombre.');
  }
  const password = String(body.password ?? '');
  if (password.length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres.');
  const role = body.role === 'admin' ? 'admin' : 'department';
  const departmentId = role === 'department' ? String(body.departmentId ?? '') : null;
  if (role === 'department' && !departmentOf(departmentId)) {
    throw new HttpError(400, 'Selecciona un departamento para el usuario.');
  }

  const user = {
    id: newId('user'),
    username,
    name: texto(body.name, 80) || username,
    role,
    departmentId,
    passwordHash: hashPassword(password),
  };
  state.users.push(user);
  persist();
  json(res, 201, { user: publicUser(user) });
}

async function handleEditarUsuario(req, res, id) {
  const current = requireAdmin(req);
  const body = await readJson(req);
  const state = getState();
  const user = state.users.find((u) => u.id === id);
  if (!user) throw new HttpError(404, 'Usuario no encontrado.');

  const nextRole = body.role !== undefined ? (body.role === 'admin' ? 'admin' : 'department') : user.role;
  const nextDepartment =
    body.departmentId !== undefined ? String(body.departmentId ?? '') : user.departmentId;
  if (nextRole === 'department' && !departmentOf(nextDepartment)) {
    throw new HttpError(400, 'Los usuarios de departamento necesitan un departamento válido.');
  }

  if (body.username !== undefined) {
    const username = normalizaUsuario(body.username);
    if (!validUsername(username)) throw new HttpError(400, 'Nombre de usuario no válido.');
    if (state.users.some((u) => u.id !== id && u.username === username)) {
      throw new HttpError(409, 'Ya existe un usuario con ese nombre.');
    }
    user.username = username;
  }

  if (body.name !== undefined) user.name = texto(body.name, 80) || user.username;

  if (body.role !== undefined) {
    const role = body.role === 'admin' ? 'admin' : 'department';
    if (user.role === 'admin' && role !== 'admin') {
      const admins = state.users.filter((u) => u.role === 'admin');
      if (admins.length <= 1) throw new HttpError(400, 'Debe existir al menos un usuario de economato.');
      if (user.id === current.id) throw new HttpError(400, 'No puedes quitarte a ti mismo el rol de economato.');
    }
    user.role = role;
    if (role === 'admin') user.departmentId = null;
  }

  if (body.departmentId !== undefined && user.role === 'department') {
    user.departmentId = String(body.departmentId ?? '');
  }

  if (body.password !== undefined && body.password !== '') {
    const password = String(body.password);
    if (password.length < 6) throw new HttpError(400, 'La contraseña debe tener al menos 6 caracteres.');
    user.passwordHash = hashPassword(password);
  }

  persist();
  json(res, 200, { user: publicUser(user) });
}

function handleBorrarUsuario(req, res, id) {
  const current = requireAdmin(req);
  const state = getState();
  const user = state.users.find((u) => u.id === id);
  if (!user) throw new HttpError(404, 'Usuario no encontrado.');
  if (user.id === current.id) throw new HttpError(400, 'No puedes borrar tu propio usuario.');
  if (user.role === 'admin' && state.users.filter((u) => u.role === 'admin').length <= 1) {
    throw new HttpError(400, 'Debe existir al menos un usuario de economato.');
  }
  state.users = state.users.filter((u) => u.id !== id);
  persist();
  json(res, 200, { ok: true });
}

export async function handleApi(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;

  try {
    if (pathname === '/api/login' && method === 'POST') return await handleLogin(req, res);
    if (pathname === '/api/logout' && method === 'POST') return handleLogout(req, res);
    if (pathname === '/api/me' && method === 'GET') return handleMe(req, res);
    if (pathname === '/api/catalogo' && method === 'GET') return handleCatalogo(req, res, url);
    if (pathname === '/api/pedidos' && method === 'GET') return handlePedidosDia(req, res, url);
    if (pathname === '/api/resumen' && method === 'GET') return handleResumen(req, res, url);
    if (pathname === '/api/resumen.csv' && method === 'GET') return handleResumenCsv(req, res, url);

    let match = pathname.match(/^\/api\/pedidos\/([^/]+)\/([^/]+)$/);
    if (match && method === 'PUT') {
      return await handleGuardarPedido(req, res, decodeURIComponent(match[1]), decodeURIComponent(match[2]));
    }

    if (pathname === '/api/admin/catalogo' && method === 'GET') return handleAdminCatalogo(req, res, url);
    if (pathname === '/api/admin/nombres' && method === 'GET') return handleAdminNombres(req, res);
    if (pathname === '/api/admin/calendario' && method === 'GET') return handleAdminCalendario(req, res);
    if (pathname === '/api/admin/calendario' && method === 'PUT') {
      return await handleEditarCalendario(req, res);
    }
    let calendarMatch = pathname.match(/^\/api\/admin\/calendario\/([^/]+)$/);
    if (calendarMatch && method === 'DELETE') {
      return handleBorrarCalendario(req, res, decodeURIComponent(calendarMatch[1]));
    }
    if (pathname === '/api/admin/unificar-nombres' && method === 'POST') {
      return await handleUnificarNombres(req, res);
    }
    if (pathname === '/api/admin/mantener-variantes' && method === 'POST') {
      return await handleMantenerVariantes(req, res);
    }
    if (pathname === '/api/admin/restaurar-variantes' && method === 'POST') {
      return handleRestaurarVariantes(req, res);
    }
    if (pathname === '/api/admin/articulos' && method === 'POST') return await handleCrearArticulo(req, res);

    match = pathname.match(/^\/api\/admin\/articulos\/([^/]+)$/);
    if (match && method === 'PUT') return await handleEditarArticulo(req, res, match[1]);
    if (match && method === 'DELETE') return handleBorrarArticulo(req, res, match[1]);

    if (pathname === '/api/admin/categorias' && method === 'POST') return await handleCrearCategoria(req, res);
    match = pathname.match(/^\/api\/admin\/categorias\/([^/]+)$/);
    if (match && method === 'PUT') return await handleEditarCategoria(req, res, match[1]);
    if (match && method === 'DELETE') return handleBorrarCategoria(req, res, match[1]);

    if (pathname === '/api/admin/usuarios' && method === 'GET') return handleUsuarios(req, res);
    if (pathname === '/api/admin/usuarios' && method === 'POST') return await handleCrearUsuario(req, res);
    match = pathname.match(/^\/api\/admin\/usuarios\/([^/]+)$/);
    if (match && method === 'PUT') return await handleEditarUsuario(req, res, match[1]);
    if (match && method === 'DELETE') return handleBorrarUsuario(req, res, match[1]);

    if (pathname === '/api/estado') return json(res, 200, { ok: true, date: todayMadrid() });

    throw new HttpError(404, 'No encontrado.');
  } catch (err) {
    if (err instanceof HttpError) return json(res, err.status, { error: err.message });
    console.error('[api]', err);
    return json(res, 500, { error: 'Se ha producido un error inesperado.' });
  }
}
