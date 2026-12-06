/**
 * Pruebas de integración de la API.
 *
 * Arranca un servidor aislado (directorio de datos temporal y puerto aleatorio),
 * ejecuta el flujo completo y lo apaga al terminar.
 *
 * Uso: npm test
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let base = '';
let cookie = '';
let passes = 0;
let failures = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passes += 1;
    console.log(`  ok   ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function req(method, pathname, body, { json = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${base}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  const setCookie = response.headers.getSetCookie ? response.headers.getSetCookie() : [];
  if (setCookie.length) cookie = setCookie[0].split(';')[0];
  const text = await response.text();
  let data = null;
  if (json && (response.headers.get('content-type') || '').includes('application/json')) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { status: response.status, data, text, headers: response.headers };
}

async function login(username, password) {
  cookie = '';
  return req('POST', '/api/login', { username, password });
}

async function startServer() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'economato-test-'));
  for (let intento = 0; intento < 5; intento += 1) {
    const port = 3400 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1' },
      stdio: 'ignore',
    });
    const url = `http://127.0.0.1:${port}`;
    const start = Date.now();
    let alive = true;
    child.once('exit', () => {
      alive = false;
    });
    while (Date.now() - start < 12000) {
      if (!alive) break;
      try {
        const response = await fetch(`${url}/api/estado`);
        if (response.ok) return { child, url, dataDir };
      } catch {
        /* todavía arrancando */
      }
      await sleep(200);
    }
    child.kill();
    if (alive) {
      throw new Error('El servidor de pruebas no responde');
    }
  }
  throw new Error('No se ha podido arrancar el servidor de pruebas');
}

let server = null;

try {
  server = await startServer();
  base = server.url;
  console.log(`\nServidor de pruebas: ${base}\n`);

  const FECHA = new Date().toISOString().slice(0, 10);
  const MES = FECHA.slice(0, 7);

  console.log('1. Autenticación');
  let r = await req('GET', '/api/me');
  check('sin sesión /api/me devuelve 401', r.status === 401);

  r = await login('cafeteria', 'incorrecta');
  check('contraseña incorrecta devuelve 401', r.status === 401);

  r = await login('cafeteria', 'cafeteria2026');
  check('login de cafetería correcto', r.status === 200 && r.data?.user?.role === 'department');

  r = await req('GET', '/api/me');
  check('la sesión devuelve cafetería', r.data?.user?.departmentId === 'cafeteria');
  check('la fecha del servidor llega en /api/me', typeof r.data?.today === 'string' && r.data.today.length === 10);

  const HOY = r.data.today;

  console.log('\n2. Catálogo y guardado');
  r = await req('GET', '/api/catalogo');
  check('catálogo de cafetería con 96 artículos', r.data?.articles?.length === 96, `len=${r.data?.articles?.length}`);
  check('el stock teórico llega al cliente', r.data?.articles?.some((a) => a.stockText === '2 CAJAS'));

  const items = [
    { articleId: 'art-cafeteria-004', cajas: 2, unidades: 0 },
    { articleId: 'art-cafeteria-007', cajas: 0, unidades: 6 },
    { articleId: 'art-cafeteria-020', cajas: 1, unidades: 2 },
    { articleId: 'art-cafeteria-005', cajas: 0, unidades: 0 },
    { articleId: 'no-existe', cajas: 5, unidades: 0 },
  ];
  r = await req('PUT', `/api/pedidos/cafeteria/${HOY}`, { items });
  check('guarda el pedido', r.status === 200 && Boolean(r.data?.order?.id));
  check('solo guarda artículos con cantidad', r.data?.order?.items?.length === 3, `len=${r.data?.order?.items?.length}`);
  check('suma cajas correctamente', r.data?.order?.totals?.cajas === 3);
  check('suma unidades correctamente', r.data?.order?.totals?.unidades === 8);
  check('guarda la categoría (nula en cafetería)', r.data?.order?.items?.[0]?.category === null);
  check('guarda una copia del stock teórico', r.data?.order?.items?.[0]?.stockText === '2 CAJAS');

  r = await req('GET', `/api/pedidos?fecha=${HOY}`);
  check('recupera el pedido del día', r.data?.orders?.length === 1);
  check('el pedido es de cafetería', r.data?.orders?.[0]?.departmentId === 'cafeteria');

  r = await req('PUT', `/api/pedidos/wimbledon/${HOY}`, {
    items: [{ articleId: 'art-wimbledon-005', cajas: 1, unidades: 0 }],
  });
  check('un departamento no puede guardar en otro (403)', r.status === 403);

  console.log('\n3. Hoja imprimible');
  r = await req('GET', `/imprimir?fecha=${HOY}&departamento=cafeteria`);
  check('la hoja responde 200', r.status === 200);
  check('la hoja incluye el artículo pedido', r.text.includes('AGUA SIN GAS CRISTAL 0,5L.'));
  check('la hoja incluye la columna SERVIDO', r.text.includes('Servido'));
  check('la hoja incluye los totales', r.text.includes('cajas'));
  check('la hoja de economato no muestra el stock teórico', !r.text.includes('Stock teórico'));
  check('la cabecera se repite en todas las páginas', r.text.includes('doc-head-row'));

  r = await req('GET', `/imprimir?fecha=${HOY}&departamento=wimbledon`);
  check('cafetería no puede imprimir otro departamento', !r.text.includes('Wimbledon') && r.text.includes('Cafetería'));

  console.log('\n4. Economato');
  r = await login('economato', 'economato2026');
  check('login de economato', r.status === 200 && r.data?.user?.role === 'admin');

  r = await req('GET', `/api/pedidos?fecha=${HOY}`);
  check('economato ve el pedido de cafetería', r.data?.orders?.some((o) => o.departmentId === 'cafeteria'));

  r = await req('PUT', `/api/pedidos/wimbledon/${HOY}`, {
    items: [
      { articleId: 'art-wimbledon-005', cajas: 1, unidades: 0 },
      { articleId: 'art-wimbledon-006', cajas: 0, unidades: 3 },
    ],
  });
  check('economato guarda el pedido de Wimbledon', r.status === 200 && r.data?.order?.items?.length === 2);

  r = await req('GET', `/api/pedidos?fecha=${HOY}`);
  check('el día tiene dos departamentos', r.data?.orders?.length === 2);

  r = await req('GET', `/api/resumen?mes=${MES}`);
  check('resumen mensual', r.status === 200 && r.data?.totales?.pedidos === 2);
  check('resumen de cajas', r.data?.totales?.cajas === 4, JSON.stringify(r.data?.totales));
  check('resumen de artículos distintos', r.data?.totales?.articulos === 5, JSON.stringify(r.data?.totales));
  check('resumen agrupado por departamento', r.data?.departamentos?.length === 2);

  r = await req('GET', `/api/resumen?mes=mal`);
  check('mes inválido devuelve 400', r.status === 400);

  r = await req('GET', `/api/resumen.csv?mes=${MES}`, undefined, { json: false });
  check('CSV responde', r.status === 200 && r.text.includes('Producto'));
  check('CSV con una línea por artículo', r.text.trim().split('\r\n').length === 6, `lineas=${r.text.trim().split('\r\n').length}`);

  r = await req('GET', `/imprimir?fecha=${HOY}&departamento=todos`);
  check('hoja conjunta de todos los departamentos', r.status === 200 && r.text.includes('Cafetería') && r.text.includes('Wimbledon'));

  r = await req('GET', `/imprimir/resumen?mes=${MES}`);
  check('resumen imprimible', r.status === 200 && r.text.includes('RESUMEN MENSUAL'));
  check('el resumen imprime una tabla por departamento', r.text.includes('dept-block'));
  check('el resumen no muestra el stock teórico', !r.text.includes('Stock teórico'));

  console.log('\n5. Artículos ocultos');
  r = await req('PUT', '/api/admin/articulos/art-cafeteria-004', { active: false });
  check('ocultar artículo', r.status === 200 && r.data?.article?.active === false);
  r = await req('GET', '/api/catalogo');
  check('el artículo oculto sale del catálogo', !r.data?.articles?.some((a) => a.id === 'art-cafeteria-004'));
  r = await req('PUT', `/api/pedidos/cafeteria/${HOY}`, { items });
  check('el pedido conserva el artículo oculto', r.data?.order?.items?.some((i) => i.articleId === 'art-cafeteria-004'));
  r = await req('PUT', '/api/admin/articulos/art-cafeteria-004', { active: true });
  check('volver a mostrar el artículo', r.status === 200 && r.data?.article?.active === true);

  console.log('\n6. Realizado por y artículos manuales');
  r = await req('PUT', `/api/pedidos/desayunos/${HOY}`, {
    requestedBy: 'Ana de Prueba',
    items: [
      { articleId: 'art-desayunos-005', cajas: 1, unidades: 0 },
      { articleId: 'manual-leche-de-prueba', custom: true, name: 'LECHE DE PRUEBA', cajas: 2, unidades: 3 },
    ],
  });
  check('guarda quién realiza el pedido', r.status === 200 && r.data?.order?.requestedBy === 'Ana de Prueba');
  check('guarda el artículo manual', r.data?.order?.items?.some((i) => i.custom && i.name === 'LECHE DE PRUEBA'));
  check(
    'el artículo manual va en su categoría',
    r.data?.order?.items?.find((i) => i.custom)?.category === 'Añadidos manualmente',
  );
  check('suma cajas y unidades del manual', r.data?.order?.totals?.cajas === 3 && r.data?.order?.totals?.unidades === 3);

  r = await req('GET', `/api/pedidos?fecha=${HOY}`);
  const pedidoDesayunos = r.data?.orders?.find((o) => o.departmentId === 'desayunos');
  check('el día recibe a la persona', pedidoDesayunos?.requestedBy === 'Ana de Prueba');

  r = await req('GET', `/imprimir?fecha=${HOY}&departamento=desayunos`);
  check('la hoja muestra a quién realiza el pedido', r.text.includes('Realizado por:') && r.text.includes('Ana de Prueba'));
  check('la hoja incluye el artículo manual', r.text.includes('LECHE DE PRUEBA') && r.text.includes('Añadidos manualmente'));

  r = await req('GET', `/api/resumen?mes=${MES}`);
  check('el resumen incluye el artículo manual', r.data?.articulos?.some((a) => a.name === 'LECHE DE PRUEBA'));

  r = await req('PUT', `/api/pedidos/desayunos/${HOY}`, { items: [] });
  check('limpiar el pedido de prueba', r.status === 200 && r.data?.order === null);

  console.log('\n7. Administración');
  r = await req('GET', '/api/admin/catalogo?departamento=cafeteria');
  check('catálogo de administración', r.status === 200 && r.data?.articles?.length === 96);

  r = await req('POST', '/api/admin/categorias', { departmentId: 'cafeteria', name: 'CATEGORÍA DE PRUEBA' });
  check('crear categoría', r.status === 201 && Boolean(r.data?.category?.id));
  const catId = r.data?.category?.id;

  r = await req('POST', '/api/admin/articulos', {
    departmentId: 'cafeteria',
    name: 'ARTÍCULO DE PRUEBA',
    categoryId: catId,
    stockText: '3 cajas',
  });
  check('crear artículo', r.status === 201 && Boolean(r.data?.article?.id));
  const artId = r.data?.article?.id;

  r = await req('PUT', `/api/admin/articulos/${artId}`, { name: 'ARTÍCULO EDITADO', stockText: '4 cajas' });
  check('editar artículo', r.status === 200 && r.data?.article?.name === 'ARTÍCULO EDITADO');

  r = await req('DELETE', `/api/admin/articulos/${artId}`);
  check('borrar artículo', r.status === 200);

  r = await req('DELETE', `/api/admin/categorias/${catId}`);
  check('borrar categoría', r.status === 200);

  r = await req('GET', '/api/admin/usuarios');
  check('listar usuarios', r.status === 200 && r.data?.users?.length === 7);

  r = await req('POST', '/api/admin/usuarios', {
    username: 'prueba',
    name: 'Usuario de prueba',
    role: 'department',
    departmentId: 'desayunos',
    password: 'prueba123',
  });
  check('crear usuario', r.status === 201 && Boolean(r.data?.user?.id));
  const userId = r.data?.user?.id;

  r = await req('POST', '/api/admin/usuarios', {
    username: 'sin-departamento',
    name: 'Sin departamento',
    role: 'department',
    password: 'prueba123',
  });
  check('usuario de departamento sin departamento devuelve 400', r.status === 400);

  r = await req('PUT', `/api/admin/usuarios/${userId}`, { name: 'Usuario de prueba 2' });
  check('editar usuario', r.status === 200 && r.data?.user?.name === 'Usuario de prueba 2');

  r = await login('prueba', 'prueba123');
  check('el usuario nuevo puede entrar', r.status === 200 && r.data?.user?.departmentId === 'desayunos');

  r = await req('GET', `/api/pedidos?fecha=${HOY}&departamento=wimbledon`);
  check(
    'un departamento no ve pedidos de otro',
    r.status === 403 || r.data?.orders?.every((o) => o.departmentId === 'desayunos'),
  );

  await login('economato', 'economato2026');
  r = await req('DELETE', `/api/admin/usuarios/${userId}`);
  check('borrar usuario', r.status === 200);

  r = await req('DELETE', '/api/admin/usuarios/user-economato');
  check('no se puede borrar el propio usuario', r.status === 400);

  console.log('\n8. Vaciado y archivos estáticos');
  r = await req('PUT', `/api/pedidos/wimbledon/${HOY}`, { items: [] });
  check('vaciar un pedido', r.status === 200 && r.data?.order === null);
  r = await req('GET', `/api/pedidos?fecha=${HOY}`);
  check('queda solo el pedido de cafetería', r.data?.orders?.length === 1);

  cookie = '';
  r = await req('GET', '/', undefined, { json: false });
  check('/ sin sesión redirige al login', r.status === 302 && r.headers.get('location') === '/login');

  r = await req('GET', '/login', undefined, { json: false });
  check('/login sin sesión responde', r.status === 200 && r.text.includes('Entrar'));

  r = await req('GET', '/imprimir', undefined, { json: false });
  check('/imprimir sin sesión redirige al login', r.status === 302);

  r = await req('GET', '/css/app.css', undefined, { json: false });
  check('CSS servido', r.status === 200 && (r.headers.get('content-type') || '').includes('text/css'));

  r = await req('GET', '/js/app.js', undefined, { json: false });
  check('JavaScript servido', r.status === 200 && (r.headers.get('content-type') || '').includes('javascript'));

  r = await req('GET', '/manifest.webmanifest', undefined, { json: false });
  check(
    'manifest de instalación servido',
    r.status === 200 && (r.headers.get('content-type') || '').includes('manifest'),
  );

  r = await req('GET', '/icon-192.png', undefined, { json: false });
  check('icono de la aplicación servido', r.status === 200 && (r.headers.get('content-type') || '').includes('image/png'));

  r = await req('GET', '/../server.js', undefined, { json: false });
  check('no se puede salir del directorio público', r.status === 404 || r.status === 403);

  r = await login('cafeteria', 'cafeteria2026');
  r = await req('GET', '/', undefined, { json: false });
  check('/ con sesión sirve la aplicación', r.status === 200 && r.text.includes('id="app"'));

  r = await req('POST', '/api/logout');
  check('logout', r.status === 200);
  r = await req('GET', '/api/me');
  check('la sesión queda invalidada', r.status === 401);

  console.log(`\nResultado: ${passes} correctas, ${failures} fallidas\n`);
  process.exitCode = failures ? 1 : 0;
} catch (error) {
  console.error('\nError en las pruebas:', error);
  process.exitCode = 1;
} finally {
  if (server?.child) server.child.kill();
  if (server?.dataDir) {
    await sleep(300);
    fs.rmSync(server.dataDir, { recursive: true, force: true });
  }
}
