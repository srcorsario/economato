import * as store from './store.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parse(path) {
  return new URL(path, globalThis.location?.origin || 'http://localhost');
}

async function dispatch(method, path, body) {
  const url = parse(path);
  const p = url.pathname.replace(/\/+$/, '') || '/';

  if (p === '/api/estado') return { ok: true, date: store.todayMadrid() };

  if (p === '/api/me' && method === 'GET') return store.getMe();
  if (p === '/api/login' && method === 'POST') {
    const user = await store.login(body?.username, body?.password);
    return { user };
  }
  if (p === '/api/logout' && method === 'POST') {
    store.logout();
    return { ok: true };
  }

  if (p === '/api/catalogo' && method === 'GET') {
    const me = await store.getMe();
    const requested = url.searchParams.get('departamento');
    const departmentId = me.user.role === 'admin' ? requested : me.user.departmentId;
    return store.getCatalog(departmentId);
  }

  if (p === '/api/pedidos' && method === 'GET') {
    return store.getOrders(
      url.searchParams.get('fecha') || store.todayMadrid(),
      url.searchParams.get('departamento') || 'todos',
    );
  }

  let match = p.match(/^\/api\/pedidos\/([^/]+)\/([^/]+)$/);
  if (match && method === 'PUT') {
    return store.saveOrder(decodeURIComponent(match[1]), decodeURIComponent(match[2]), body);
  }

  if (p === '/api/resumen' && method === 'GET') {
    const data = await store.getResumen(
      url.searchParams.get('mes') || store.todayMadrid().slice(0, 7),
      url.searchParams.get('departamento') || 'todos',
    );
    return {
      mes: data.mes,
      departamentos: data.departamentos,
      articulos: data.articulos,
      totales: data.totales,
      pedidos: data.pedidos.map((order) => ({
        id: order.id,
        date: order.date,
        departmentId: order.departmentId,
        departmentName:
          data.departamentos.find((d) => d.id === order.departmentId)?.name ?? order.departmentId,
        requestedBy: order.requestedBy || '',
        notes: order.notes || '',
        updatedAt: order.updatedAt || null,
        lineas: order.items.length,
        cajas: order.items.reduce((n, i) => n + (i.cajas || 0), 0),
        paquetes: order.items.reduce((n, i) => n + (i.paquetes || 0), 0),
        unidades: order.items.reduce((n, i) => n + (i.unidades || 0), 0),
      })),
    };
  }

  if (p === '/api/admin/catalogo' && method === 'GET') {
    return store.getAdminCatalog(url.searchParams.get('departamento'));
  }

  if (p === '/api/admin/nombres' && method === 'GET') {
    return store.getNombresAdmin();
  }
  if (p === '/api/admin/calendario' && method === 'GET') {
    return store.getAdminCalendario();
  }
  if (p === '/api/admin/calendario' && method === 'PUT') {
    return store.editarCalendario(body.date, body.working, body.note);
  }
  match = p.match(/^\/api\/admin\/calendario\/([^/]+)$/);
  if (match && method === 'DELETE') {
    return store.borrarCalendario(decodeURIComponent(match[1]));
  }
  if (p === '/api/admin/unificar-nombres' && method === 'POST') {
    return store.unificarNombres(body.ids, body.name);
  }
  if (p === '/api/admin/mantener-variantes' && method === 'POST') {
    return store.mantenerVariantes(body.signature);
  }
  if (p === '/api/admin/restaurar-variantes' && method === 'POST') {
    return store.restaurarVariantes();
  }

  if (p === '/api/admin/articulos' && method === 'POST') {
    const article = await store.crearArticulo(body);
    return { article };
  }
  match = p.match(/^\/api\/admin\/articulos\/([^/]+)$/);
  if (match && method === 'PUT') {
    const article = await store.editarArticulo(decodeURIComponent(match[1]), body);
    return { article };
  }
  if (match && method === 'DELETE') {
    await store.borrarArticulo(decodeURIComponent(match[1]));
    return { ok: true };
  }

  if (p === '/api/admin/categorias' && method === 'POST') {
    const category = await store.crearCategoria(body);
    return { category };
  }
  match = p.match(/^\/api\/admin\/categorias\/([^/]+)$/);
  if (match && method === 'PUT') {
    const category = await store.editarCategoria(decodeURIComponent(match[1]), body);
    return { category };
  }
  if (match && method === 'DELETE') {
    await store.borrarCategoria(decodeURIComponent(match[1]));
    return { ok: true };
  }

  if (p === '/api/admin/usuarios' && method === 'GET') return store.getUsersAdmin();
  if (p === '/api/admin/usuarios' && method === 'POST') {
    const user = await store.crearUsuario(body);
    return { user };
  }
  match = p.match(/^\/api\/admin\/usuarios\/([^/]+)$/);
  if (match && method === 'PUT') {
    const user = await store.editarUsuario(decodeURIComponent(match[1]), body);
    return { user };
  }
  if (match && method === 'DELETE') {
    await store.borrarUsuario(decodeURIComponent(match[1]));
    return { ok: true };
  }

  throw new ApiError(404, 'No encontrado.');
}

async function request(method, path, body) {
  try {
    return await dispatch(method, path, body);
  } catch (error) {
    if (error instanceof store.GhError) {
      if (error.status === 401 && !String(path).startsWith('/api/login')) {
        store.logout();
      }
      throw new ApiError(error.status, error.message);
    }
    if (error instanceof ApiError) throw error;
    console.error(error);
    throw new ApiError(500, 'Se ha producido un error inesperado.');
  }
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  put: (path, body) => request('PUT', path, body),
  del: (path) => request('DELETE', path),
  text: async (path) => {
    const url = parse(path);
    if (url.pathname === '/api/resumen.csv') {
      return store.getResumenCsv(
        url.searchParams.get('mes') || store.todayMadrid().slice(0, 7),
        url.searchParams.get('departamento') || 'todos',
      );
    }
    throw new ApiError(404, 'No encontrado.');
  },
};
