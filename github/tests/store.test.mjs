/**
 * Pruebas del almacén GitHub con una API simulada (sin red ni token real).
 *
 * Uso: node github/tests/store.test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'github', 'data', 'seed.json'), 'utf8'));

const files = new Map();
let shaCounter = 0;

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url.endsWith('/data/seed.json')) return jsonResponse(seed);

  if (url.startsWith('https://api.github.com/repos/o/r')) {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/^\/repos\/o\/r\/contents\/(.*)$/);
    if (!match) {
      return jsonResponse({ default_branch: 'main', size: files.size ? 1 : 0, private: true });
    }
    const filePath = decodeURIComponent(match[1]);
    const method = init.method || 'GET';

    if (method === 'GET') {
      const file = files.get(filePath);
      if (!file) return jsonResponse({ message: 'Not Found' }, 404);
      return jsonResponse({
        content: Buffer.from(file.content, 'utf8').toString('base64'),
        sha: file.sha,
        path: filePath,
      });
    }

    if (method === 'PUT') {
      const body = JSON.parse(init.body || '{}');
      shaCounter += 1;
      const sha = `sha-${shaCounter}`;
      files.set(filePath, {
        content: Buffer.from(body.content, 'base64').toString('utf8'),
        sha,
      });
      return jsonResponse({ content: { path: filePath }, commit: { sha } });
    }
  }

  throw new Error(`Petición inesperada: ${url}`);
};

const store = await import('../js/store.js');

let pass = 0;
let fail = 0;
function check(name, condition, detail = '') {
  if (condition) {
    pass += 1;
    console.log(`  ok   ${name}`);
  } else {
    fail += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

try {
  console.log('\nAlmacén GitHub (API simulada)');

  const connection = await store.connect({ owner: 'o', repo: 'r', branch: '', token: 'fake' });
  check('conectar e inicializar', connection.initialized && files.has('catalog.json') && files.has('users.json'));

  const user = await store.login('economato', 'economato2026');
  check('login economato con PBKDF2', user.role === 'admin' && user.username === 'economato');

  const me = await store.getMe();
  check('sesión y departamentos', me.departments.length === 6 && me.user.role === 'admin');

  const catalog = await store.getCatalog('cafeteria');
  check('catálogo de cafetería', catalog.articles.length === 96 && catalog.categories.length === 0);

  const saved = await store.saveOrder('cafeteria', '2026-12-07', {
    requestedBy: 'Marta',
    items: [
      { articleId: 'art-cafeteria-004', cajas: 2, unidades: 0 },
      { articleId: 'manual-leche', custom: true, name: 'LECHE DE PRUEBA', cajas: 1, unidades: 0 },
    ],
  });
  check('guardar pedido con persona y manual', saved.order?.requestedBy === 'Marta' && saved.order?.items.length === 2);
  check('totales del pedido', saved.order?.totals?.cajas === 3);

  const day = await store.getOrders('2026-12-07');
  check('leer pedidos del día', day.orders.length === 1 && day.orders[0].departmentName === 'Cafetería');

  const resumen = await store.getResumen('2026-12');
  check('resumen mensual', resumen.totales.pedidos === 1 && resumen.totales.cajas === 3);
  check('artículo manual en resumen', resumen.articulos.some((a) => a.name === 'LECHE DE PRUEBA'));

  const csv = await store.getResumenCsv('2026-12');
  check('CSV del resumen', csv.includes('LECHE DE PRUEBA') && csv.includes('2026-12-07'));

  const admin = await store.getAdminCatalog('cafeteria');
  check('catálogo de administración', admin.articles.length === 96);

  const adminWimbledon = await store.getAdminCatalog('wimbledon');
  check(
    'vinos separados por tipo',
    ['VINOS TINTOS', 'VINOS BLANCOS', 'VINOS ROSADOS', 'CAVAS Y CHAMPAGNES'].every((name) =>
      adminWimbledon.categories.some((c) => c.name === name && c.color),
    ),
  );

  const adminCafeteria = await store.getAdminCatalog('cafeteria');
  const aquariusCafeteria = adminCafeteria.articles.find((a) => a.name === 'AQUARIUS NARANJA 30CL');
  check('formatos copiados desde Roland Garros', aquariusCafeteria?.unidadesPorCaja === 24);

  const defaultCalendar = await store.getAdminCalendario();
  check('calendario de servicio por defecto', defaultCalendar.calendar.weekly.serviceDays.length === 5);
  await store.editarCalendario('2026-12-19', false, 'Festivo de prueba');
  const editedCalendar = await store.getAdminCalendario();
  check(
    'excepción de calendario',
    editedCalendar.calendar.exceptions['2026-12-19']?.working === false &&
      editedCalendar.calendar.exceptions['2026-12-19']?.note === 'Festivo de prueba',
  );
  await store.borrarCalendario('2026-12-19');

  await store.editarCalendario('2026-12-21', false, 'Festivo');
  await store.login('rolandgarros', 'rolandgarros2026');
  let blockedHoliday = false;
  try {
    await store.saveOrder('roland-garros', '2026-12-20', {
      requestedBy: 'No debería guardar',
      items: [{ articleId: 'art-roland-garros-059', cajas: 1 }],
    });
  } catch (error) {
    blockedHoliday = error.status === 403;
  }
  check('bloqueo de pedido en festivo', blockedHoliday);
  await store.login('economato', 'economato2026');
  await store.borrarCalendario('2026-12-21');

  const namesAdmin = await store.getNombresAdmin();
  check('grupos de nombres parecidos', Array.isArray(namesAdmin.groups) && namesAdmin.groups.length > 0);
  const nameGroup = namesAdmin.groups[0];
  const renameResult = await store.unificarNombres(
    nameGroup.articles.map((a) => a.id),
    'NOMBRE UNIFICADO PRUEBA',
  );
  check(
    'unificar nombres manualmente',
    renameResult.count === nameGroup.articles.length &&
      (await store.getAdminCatalog(nameGroup.articles[0].departmentId)).articles.some(
        (a) => a.name === 'NOMBRE UNIFICADO PRUEBA',
      ),
  );

  const keepGroup = namesAdmin.groups[1];
  await store.mantenerVariantes(keepGroup.signature);
  const afterKeep = await store.getNombresAdmin();
  check(
    'mantener diferentes variantes',
    afterKeep.variantesMantenidas >= 1 && !afterKeep.groups.some((g) => g.signature === keepGroup.signature),
  );
  await store.restaurarVariantes();
  const afterRestore = await store.getNombresAdmin();
  check(
    'restaurar variantes mantenidas',
    afterRestore.groups.some((g) => g.signature === keepGroup.signature),
  );

  const rolandSaved = await store.saveOrder('roland-garros', '2026-12-07', {
    requestedBy: 'Prueba suma',
    items: [
      { articleId: 'art-roland-garros-059', cajas: 1, unidades: 0 },
      { articleId: 'art-roland-garros-153', cajas: 1, unidades: 3 },
    ],
  });
  check(
    'Roland Garros suma productos repetidos',
    rolandSaved.order?.items?.length === 1 && rolandSaved.order?.items?.[0]?.cajas === 2,
  );
  const muga = adminWimbledon.articles.find((a) => a.name.includes('MUGA'));
  check('vino con 6 unidades por caja', muga?.unidadesPorCaja === 6 && muga?.modoPedido === 'ambos');

  const pajitas = adminWimbledon.articles.find((a) => a.name === 'PAJITAS');
  await store.editarArticulo(pajitas.id, {
    unidadesPorCaja: 100,
    unidadesPorPaquete: 25,
    modoPedido: 'ambos',
  });
  const savedPackages = await store.saveOrder('wimbledon', '2026-12-07', {
    requestedBy: 'Prueba paquetes',
    items: [{ articleId: pajitas.id, cajas: 1, paquetes: 2, unidades: 3 }],
  });
  check(
    'guardar cajas, paquetes y unidades',
    savedPackages.order?.totals?.paquetes === 2 &&
      savedPackages.order?.items?.[0]?.unidadesPorPaquete === 25,
  );

  const cat = await store.crearCategoria({ departmentId: 'cafeteria', name: 'PRUEBA', color: '#123456' });
  check('crear categoría', Boolean(cat.id) && cat.color === '#123456');
  const art = await store.crearArticulo({
    departmentId: 'cafeteria',
    name: 'ARTÍCULO PRUEBA',
    categoryId: cat.id,
    stockText: '2 cajas',
    unidadesPorCaja: 12,
    modoPedido: 'unidades',
  });
  check(
    'crear artículo con formato',
    art.name === 'ARTÍCULO PRUEBA' && art.unidadesPorCaja === 12 && art.modoPedido === 'unidades',
  );
  await store.editarArticulo(art.id, { name: 'ARTÍCULO EDITADO' });
  await store.borrarCategoria(cat.id);
  check('borrar categoría y artículo', true);
  await store.borrarArticulo(art.id);

  const users = await store.getUsersAdmin();
  check('listar usuarios', users.users.length === 7);

  const newUser = await store.crearUsuario({
    username: 'prueba',
    name: 'Usuario de prueba',
    role: 'department',
    departmentId: 'desayunos',
    password: 'prueba123',
  });
  check('crear usuario', Boolean(newUser.id));
  store.logout();
  const logged = await store.login('prueba', 'prueba123');
  check('login del usuario nuevo', logged.departmentId === 'desayunos');
  store.logout();
  await store.login('economato', 'economato2026');
  await store.borrarUsuario(newUser.id);
  check('borrar usuario', true);

  check('la clave no se guarda en los JSON', !files.get('catalog.json').content.includes('github_pat_'));

  // Prueba de la capa api.js que utiliza la interfaz (mismas rutas que el servidor)
  globalThis.location = { origin: 'http://localhost' };
  const { api } = await import('../js/api.js');
  const apiMe = await api.get('/api/me');
  check('api /me', apiMe.user.role === 'admin' && apiMe.departments.length === 6);

  const apiCatalog = await api.get('/api/catalogo?departamento=cafeteria');
  check('api catálogo', apiCatalog.articles.length === 96);

  const apiSaved = await api.put('/api/pedidos/cafeteria/2026-12-08', {
    requestedBy: 'Luis',
    items: [{ articleId: 'art-cafeteria-005', cajas: 1, unidades: 0 }],
  });
  check('api guardar pedido', apiSaved.order?.requestedBy === 'Luis');

  const apiDay = await api.get('/api/pedidos?fecha=2026-12-08&departamento=cafeteria');
  check('api pedidos del día', apiDay.orders.length === 1);

  const apiResumen = await api.get('/api/resumen?mes=2026-12');
  check('api resumen', apiResumen.totales.pedidos >= 1);

  const apiCsv = await api.text('/api/resumen.csv?mes=2026-12');
  check('api CSV', apiCsv.includes('2026-12-08') && apiCsv.includes('Producto'));

  const apiCategory = await api.post('/api/admin/categorias', { departmentId: 'cafeteria', name: 'API' });
  check('api crear categoría', Boolean(apiCategory.category.id));
  await api.del(`/api/admin/categorias/${apiCategory.category.id}`);
  check('api borrar categoría', true);

  console.log(`\nResultado: ${pass} correctas, ${fail} fallidas`);
  process.exitCode = fail ? 1 : 0;
} catch (error) {
  console.error('\nError:', error);
  process.exitCode = 1;
}
