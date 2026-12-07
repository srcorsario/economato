import { api } from './api.js';
import * as ui from './ui.js';
import {
  calendarioMes,
  esDiaServicio,
  normalizarCalendario,
  notaCalendario,
  puedePedir,
  sumarDias,
} from './calendario.js';

const state = {
  user: null,
  departments: [],
  today: '',
  view: null,
  date: '',
  mes: '',
  search: '',
  catalog: null,
  order: null,
  items: new Map(),
  monthOrders: [],
  articleMap: new Map(),
  requestedBy: '',
  orderNotes: '',
  dirty: false,
  saving: false,
  dia: null,
  diaMonthOrders: [],
  diaDept: 'todos',
  resumen: null,
  resumenDept: 'todos',
  adminTab: 'articulos',
  adminDept: null,
  adminData: null,
  adminUsers: null,
  adminNombres: null,
  adminCalendario: null,
  adminCalMonth: '',
  adminCalDate: '',
  adminSearch: '',
};

let viewEl = null;

boot();

async function boot() {
  try {
    const data = await api.get('/api/me');
    state.user = data.user;
    state.departments = data.departments;
    state.today = data.today;
    state.date = data.today;
    state.mes = data.today.slice(0, 7);
    state.adminDept = data.user.departmentId || data.departments[0]?.id || null;

    renderShell();
    window.addEventListener('hashchange', route);
    route();
  } catch (error) {
    if (error.status === 401) {
      window.location.replace('login.html');
      return;
    }
    document.getElementById('app').innerHTML = `
      <div class="view">
        <div class="empty-state">
          ${ui.icon('alert')}
          <h3>No se ha podido cargar la aplicación</h3>
          <p>${ui.esc(error.message)}</p>
          <p style="margin-top:14px"><a class="btn ghost" href="login.html">Volver a entrar</a></p>
        </div>
      </div>`;
  }
}

function renderShell() {
  const isAdmin = state.user.role === 'admin';
  const navItems = isAdmin
    ? [
        ['#/dia', 'Día'],
        ['#/resumen', 'Resumen'],
        ['#/admin', 'Catálogo'],
      ]
    : [
        ['#/pedido', 'Pedido'],
        ['#/resumen', 'Resumen'],
      ];

  document.getElementById('app').innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="${isAdmin ? '#/dia' : '#/pedido'}">
          <span class="brand-mark">E</span>
          <span class="brand-text"><strong>ECONOMATO</strong><small>Pedidos internos</small></span>
        </a>
        <nav class="nav" id="mainnav" aria-label="Secciones">
          ${navItems.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}
        </nav>
        <div class="topbar-right">
          <span class="user-chip">
            <span class="avatar">${ui.esc(ui.initials(state.user.name))}</span>
            <span class="user-meta"><strong>${ui.esc(state.user.name)}</strong><small>${ui.esc(state.user.username)}</small></span>
          </span>
          <button class="icon-btn" id="btn-logout" type="button" title="Cerrar sesión" aria-label="Cerrar sesión">${ui.icon('logout')}</button>
        </div>
      </div>
    </header>
    <main class="view" id="view"></main>`;

  viewEl = document.getElementById('view');
  viewEl.addEventListener('click', onViewClick);
  viewEl.addEventListener('input', onViewInput);
  viewEl.addEventListener('change', onViewChange);
  viewEl.addEventListener('focusin', (event) => {
    // En tablet, al tocar una cantidad se selecciona para poder escribir encima.
    if (event.target.matches('[data-qty]')) event.target.select();
  });

  document.getElementById('btn-logout').addEventListener('click', logout);

  window.addEventListener('beforeunload', (event) => {
    if (state.dirty) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
}

async function logout() {
  try {
    await api.post('/api/logout');
  } catch {
    /* noop */
  }
  window.location.replace('login.html');
}

function route() {
  const raw = (window.location.hash || '').replace(/^#\/?/, '');
  const [root, sub] = raw.split('/');
  const isAdmin = state.user.role === 'admin';

  if (isAdmin) {
    if (!raw || root === 'pedido') return window.location.replace('#/dia');
    if (root === 'dia') return loadDia();
    if (root === 'resumen') return loadResumen();
    if (root === 'admin') return loadAdmin(sub || 'articulos');
    return window.location.replace('#/dia');
  }

  if (!raw || root === 'dia' || root === 'admin') return window.location.replace('#/pedido');
  if (root === 'pedido') return loadPedido();
  if (root === 'resumen') return loadResumen();
  return window.location.replace('#/pedido');
}

function setNav(root) {
  document.querySelectorAll('#mainnav a').forEach((a) => {
    const target = (a.getAttribute('href') || '').replace('#/', '').split('/')[0];
    a.classList.toggle('active', target === root);
  });
}

function loadingHtml(message) {
  return `<div class="loading"><span class="spinner"></span>${ui.esc(message)}</div>`;
}

function errorHtml(error) {
  return `<div class="empty-state">
    ${ui.icon('alert')}
    <h3>No se ha podido cargar</h3>
    <p>${ui.esc(error.message)}</p>
    <p style="margin-top:14px"><button class="btn ghost" data-action="reload">Reintentar</button></p>
  </div>`;
}

function emptyHtml(title, text) {
  return `<div class="empty-state">
    ${ui.icon('box')}
    <h3>${ui.esc(title)}</h3>
    <p>${ui.esc(text)}</p>
  </div>`;
}

/* ======================================================================
   PEDIDO DE DEPARTAMENTO
   ====================================================================== */

async function loadPedido() {
  state.view = 'pedido';
  setNav('pedido');
  viewEl.innerHTML = loadingHtml('Cargando catálogo…');

  try {
    const month = state.date.slice(0, 7);
    const [catalog, orders, monthData] = await Promise.all([
      api.get(`/api/catalogo?departamento=${encodeURIComponent(state.user.departmentId)}`),
      api.get(`/api/pedidos?fecha=${state.date}&departamento=${encodeURIComponent(state.user.departmentId)}`),
      api.get(`/api/resumen?mes=${month}`),
    ]);

    if (state.view !== 'pedido') return;

    state.catalog = catalog;
    state.articleMap = new Map(catalog.articles.map((a) => [a.id, a]));
    state.monthOrders = monthData.pedidos || [];
    state.order = orders.orders[0] || null;
    state.items = new Map();
    for (const item of state.order?.items || []) {
      state.items.set(item.articleId, {
        cajas: item.cajas || 0,
        paquetes: item.paquetes || 0,
        unidades: item.unidades || 0,
        name: item.name,
        note: item.note || '',
        custom: Boolean(item.custom),
        unidadesPorCaja: item.unidadesPorCaja ?? null,
        unidadesPorPaquete: item.unidadesPorPaquete ?? null,
        modoPedido: item.modoPedido || 'ambos',
      });
    }
    state.requestedBy = state.order?.requestedBy || nombreGuardado();
    state.orderNotes = state.order?.notes || '';
    state.dirty = false;
    renderPedido();
  } catch (error) {
    viewEl.innerHTML = errorHtml(error);
  }
}

function buildGroups() {
  const { categories, articles } = state.catalog;
  const groups = categories.map((category) => ({
    id: category.id,
    name: category.name,
    color: category.color || null,
    articles: [],
  }));
  const byId = new Map(groups.map((g) => [g.id, g]));
  const orphan = { id: '__none', name: 'General', color: null, articles: [] };

  for (const article of articles) {
    const group = (article.categoryId && byId.get(article.categoryId)) || orphan;
    group.articles.push(article);
  }

  const result = groups.filter((g) => g.articles.length);
  if (orphan.articles.length) result.unshift(orphan);

  // Artículos añadidos a mano y artículos que ya estaban en el pedido pero han
  // desaparecido del catálogo (ocultos o eliminados).
  const catalogIds = new Set(articles.map((a) => a.id));
  const manuales = [];
  const extras = [];
  for (const [id, item] of state.items) {
    if (catalogIds.has(id)) continue;
    if (item.custom) {
      manuales.push({
        id,
        name: item.name || 'Artículo añadido',
        stockText: null,
        categoryId: null,
        custom: true,
      });
      continue;
    }
    if (item.cajas + item.paquetes + item.unidades > 0) {
      const snapshot = state.order?.items?.find((i) => i.articleId === id);
      extras.push({
        id,
        name: snapshot?.name || 'Artículo descatalogado',
        stockText: snapshot?.stockText || null,
        categoryId: null,
      });
    }
  }
  if (manuales.length) {
    result.unshift({
      id: '__manual',
      name: 'Añadidos manualmente',
      color: '#b08d3f',
      articles: manuales,
      manual: true,
    });
  }
  if (extras.length) {
    result.push({ id: '__extras', name: 'Otros (descatalogados)', color: null, articles: extras });
  }

  return result;
}

async function cargarPedidosMes() {
  const month = state.date.slice(0, 7);
  const data = await api.get(`/api/resumen?mes=${month}`);
  state.monthOrders = data.pedidos || [];
}

function normalizarProducto(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function marcarDuplicados(groups) {
  const counts = new Map();
  for (const group of groups) {
    for (const article of group.articles) {
      const key = normalizarProducto(article.name);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  for (const group of groups) {
    for (const article of group.articles) {
      article.duplicado = counts.get(normalizarProducto(article.name)) > 1;
    }
  }
}

function renderCalendarioPedidos() {
  const calendar = normalizarCalendario(state.catalog?.calendar);
  const month = state.date.slice(0, 7);
  const days = calendarioMes(month, calendar);
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const monthLabel = ui.fmtMes(month);
  const monthTitle = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);
  const cells = [];
  for (let i = 0; i < offset; i += 1) cells.push('<span class="cal-empty"></span>');
  for (const day of days) {
    const title = day.note ? day.note : day.order ? 'Se puede pedir' : 'No hay pedido';
    cells.push(`<button type="button" class="pedido-day ${day.order ? 'can-order' : 'no-order'} ${day.date === state.date ? 'is-selected' : ''} ${day.exception ? 'has-exception' : ''}" data-action="abrir-fecha" data-date="${day.date}" title="${ui.esc(title)}">
      <span>${day.day}</span>${day.exception ? '<i class="pedido-note">!</i>' : ''}
    </button>`);
  }
  const exceptions = days.filter((day) => day.exception);
  return `<div class="panel day-calendar pedido-calendar">
    <div class="cal-head">
      <strong>${ui.esc(monthTitle)}</strong>
      <span>Calendario de pedidos</span>
    </div>
    <div class="cal-dows">${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grid">${cells.join('')}</div>
    <div class="cal-legend">
      <span class="cal-legend-dot ok"></span> Se puede pedir
      <span class="cal-legend-dot no"></span> No hay pedido
    </div>
    ${
      exceptions.length
        ? `<div class="cal-notes">${exceptions
            .map(
              (day) => `<p><strong>${ui.fmtDate(day.date)}</strong> ${day.exception.working ? 'Economato trabaja' : 'Economato no trabaja'}${day.note ? `: ${ui.esc(day.note)}` : ''}</p>`,
            )
            .join('')}</div>`
        : ''
    }
  </div>`;
}

function renderPedido() {
  const groups = buildGroups();
  if (state.catalog.department.sumarRepetidos) marcarDuplicados(groups);
  const hasArticles = groups.length > 0;
  const calendar = normalizarCalendario(state.catalog?.calendar);
  const canOrder = puedePedir(state.date, calendar);
  state.canOrder = canOrder;
  const nextService = sumarDias(state.date, 1);
  const nextNote = notaCalendario(nextService, calendar);
  const currentException = calendar.exceptions[state.date];
  const currentNote = notaCalendario(state.date, calendar);
  const blockedReason =
    currentException && !currentException.working
      ? `Economato no trabaja ese día.${currentNote ? ` ${ui.esc(currentNote)}` : ''}`
      : `Economato no trabaja el ${ui.esc(ui.fmtDateLong(nextService))}.${nextNote ? ` ${ui.esc(nextNote)}` : ''}`;
  const orderStatus = canOrder
    ? `<div class="panel order-status is-ok"><strong>Se puede pedir el ${ui.esc(ui.fmtDateLong(state.date))}.</strong> Economato prepara el pedido el ${ui.esc(ui.fmtDateLong(nextService))}.</div>`
    : `<div class="panel order-status is-blocked"><strong>No hay pedido el ${ui.esc(ui.fmtDateLong(state.date))}.</strong> ${blockedReason}</div>`;
  const monthOrders = state.monthOrders || [];
  const monthPanel = monthOrders.length
    ? `<details class="panel month-history" open>
        <summary>Pedidos guardados de ${ui.esc(ui.fmtMes(state.date.slice(0, 7)))} (${monthOrders.length})</summary>
        <div class="month-history-list">
          ${monthOrders
            .map(
              (order) => `<button type="button" class="month-order ${order.date === state.date ? 'is-current' : ''}" data-action="abrir-fecha" data-date="${ui.esc(order.date)}">
                <strong>${ui.esc(ui.fmtDateLong(order.date))}</strong>
                <span>${ui.fmtInt(order.lineas)} art. · ${ui.fmtInt(order.cajas)} cajas · ${ui.fmtInt(order.paquetes)} paq. · ${ui.fmtInt(order.unidades)} uds${order.requestedBy ? ` · ${ui.esc(order.requestedBy)}` : ''}</span>
              </button>`,
            )
            .join('')}
        </div>
      </details>`
    : '';

  viewEl.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">${ui.esc(state.catalog.department.name)}</p>
        <h1>Pedido de economato</h1>
        <p class="sub">Añade cajas, paquetes o unidades a los artículos que necesites. Solo se guardarán los que tengan cantidad, manteniendo sus categorías.${
          state.catalog.department.sumarRepetidos
            ? ' Los productos repetidos en varios almacenes se suman en un solo total.'
            : ''
        }</p>
      </div>
      <div class="head-actions">
        <button type="button" class="btn soft" data-action="nuevo-manual">${ui.icon('plus')} Añadir artículo</button>
        <a class="btn ghost" href="${printUrlDept()}" target="_blank" rel="noopener">${ui.icon('printer')} Imprimir</a>
      </div>
    </div>

    ${orderStatus}

    <div class="panel toolbar">
      <div class="toolbar-group date-nav">
        <button type="button" class="icon-btn" data-action="prev-day" title="Día anterior" aria-label="Día anterior">${ui.icon('chevron-left')}</button>
        <input type="date" id="fecha" value="${state.date}" aria-label="Fecha del pedido">
        <button type="button" class="icon-btn" data-action="next-day" title="Día siguiente" aria-label="Día siguiente">${ui.icon('chevron-right')}</button>
      </div>
      <div class="person-field">
        <label for="realizado-por">Realizado por</label>
        <input id="realizado-por" name="realizadoPor" maxlength="80" value="${ui.esc(state.requestedBy)}" placeholder="Nombre de quien hace el pedido" autocomplete="name">
      </div>
      <div class="search-box">
        ${ui.icon('search')}
        <input type="search" id="buscar" placeholder="Buscar artículo…" value="${ui.esc(state.search)}" autocomplete="off">
      </div>
      <div class="toolbar-spacer"></div>
      <div class="toolbar-meta">
        <span class="dot" id="save-dot"></span>
        <span id="save-state"></span>
      </div>
    </div>

    ${renderCalendarioPedidos()}

    ${monthPanel}

    ${
      hasArticles
        ? `<div class="cat-stack" id="cat-stack">${groups.map(renderCategoria).join('')}</div>
           <div id="search-empty" class="empty-state hidden" style="margin-top:16px">
             ${ui.icon('search')}<h3>Sin resultados</h3><p>No hay artículos que coincidan con la búsqueda.</p>
           </div>
           <details class="panel order-notes" ${state.orderNotes ? 'open' : ''}>
             <summary>Notas para economato</summary>
             <textarea id="order-notes" data-order-notes maxlength="500" rows="3" placeholder="Ej.: entregar antes de las 10:00, avisar a recepción…">${ui.esc(state.orderNotes)}</textarea>
             <p class="hint">Opcional. Aparecerá al final de la hoja del pedido.</p>
           </details>
           ${renderSavebar()}`
        : emptyHtml(
            'Sin artículos todavía',
            'Puedes añadir artículos que no estén en la lista con el botón «Añadir artículo». El personal de economato también puede darlos de alta en el catálogo.',
          )
    }`;

  updatePedidoTotals();
  updateSaveState();
  applySearch();
}

function renderCategoria(group) {
  const color = group.color || '#8a9184';
  return `<section class="cat-block ${group.manual ? 'is-manual' : ''}" data-cat="${ui.esc(group.id)}" style="--cat-color:${ui.esc(color)}">
    <div class="cat-head">
      <span class="cat-name">${ui.esc(group.name)}</span>
      <span class="cat-count">${group.articles.length}</span>
      <span class="cat-spacer"></span>
      <span class="cat-subtotal"></span>
    </div>
    <div class="art-list">
      ${group.articles.map((article) => renderArticulo(article, group)).join('')}
    </div>
  </section>`;
}

function renderArticulo(article, group) {
  const item = state.items.get(article.id) || { cajas: 0, paquetes: 0, unidades: 0 };
  const selected = item.cajas + item.paquetes + item.unidades > 0;
  const search = `${article.name} ${group.name}`.toLowerCase();
  const modo = ['ambos', 'cajas', 'paquetes', 'unidades'].includes(article.modoPedido)
    ? article.modoPedido
    : 'ambos';
  const factorCaja = Number(article.unidadesPorCaja) || 0;
  const factorPaquete = Number(article.unidadesPorPaquete) || 0;
  const muestraCajas = modo === 'ambos' || modo === 'cajas';
  const muestraPaquetes = modo === 'paquetes' || (modo === 'ambos' && Boolean(factorPaquete));
  const muestraUnidades = modo === 'ambos' || modo === 'unidades';
  const campos = Number(muestraCajas) + Number(muestraPaquetes) + Number(muestraUnidades);
  const claseCantidad = campos === 1 ? 'single-qty' : campos === 3 ? 'three-qty' : '';

  return `<article class="art-row ${selected ? 'is-selected' : ''} ${claseCantidad}" data-id="${ui.esc(article.id)}" data-search="${ui.esc(search)}">
    <div class="art-main">
      <span class="art-name">${ui.esc(article.name)}</span>
      <div class="badges">
        ${
          article.custom
            ? `<span class="stock-badge manual-badge">Añadido manualmente</span>
               <button type="button" class="manual-remove" data-action="quitar-manual" data-id="${ui.esc(article.id)}">${ui.icon('trash')} Quitar</button>`
            : article.stockText
              ? `<span class="stock-badge">Stock teórico: <b>${ui.esc(article.stockText)}</b></span>`
              : ''
        }
        ${muestraCajas && factorCaja ? `<span class="stock-badge pack-badge">1 caja = ${factorCaja} uds</span>` : ''}
        ${muestraPaquetes && factorPaquete ? `<span class="stock-badge pack-badge">1 paquete = ${factorPaquete} uds</span>` : ''}
        ${article.duplicado ? '<span class="stock-badge">Se suma con otro almacén</span>' : ''}
        ${(muestraCajas && factorCaja) || (muestraPaquetes && factorPaquete) ? `<span class="pack-eq hidden" data-eq="${ui.esc(article.id)}"></span>` : ''}
        <button type="button" class="note-btn ${item.note ? 'has-note' : ''}" data-action="nota-articulo" data-id="${ui.esc(article.id)}">${ui.icon('edit')} ${item.note ? 'Editar nota' : 'Nota'}</button>
      </div>
      ${item.note ? `<p class="art-note">${ui.esc(item.note)}</p>` : ''}
    </div>
    ${muestraCajas ? qtyBox('cajas', 'Cajas', article, item.cajas) : ''}
    ${muestraPaquetes ? qtyBox('paquetes', 'Paquetes', article, item.paquetes) : ''}
    ${muestraUnidades ? qtyBox('unidades', 'Unidades', article, item.unidades) : ''}
  </article>`;
}

function qtyBox(field, label, article, value) {
  return `<div class="qty-box">
    <span class="qty-label">${label}</span>
    <div class="stepper">
      <button type="button" class="step" data-action="step" data-id="${ui.esc(article.id)}" data-field="${field}" data-dir="-1" aria-label="Quitar ${label.toLowerCase()}">−</button>
      <input class="qty-input" data-qty data-id="${ui.esc(article.id)}" data-field="${field}" type="number" min="0" max="9999" inputmode="numeric" placeholder="0" value="${value || ''}" aria-label="${label} de ${ui.esc(article.name)}">
      <button type="button" class="step" data-action="step" data-id="${ui.esc(article.id)}" data-field="${field}" data-dir="1" aria-label="Añadir ${label.toLowerCase()}">+</button>
    </div>
  </div>`;
}

function renderSavebar() {
  return `<div class="savebar" id="savebar">
    <div class="savebar-info">
      <strong id="sel-count">0 artículos</strong>
      <small>Solo se guardan los artículos con cantidad</small>
    </div>
    <div class="savebar-totals">
      <span class="chip">Cajas <b id="tot-cajas">0</b></span>
      <span class="chip">Paquetes <b id="tot-paquetes">0</b></span>
      <span class="chip">Unidades <b id="tot-uds">0</b></span>
    </div>
    <div class="spacer"></div>
    ${state.order ? '<button type="button" class="btn ghost sm danger" data-action="eliminar-pedido">Eliminar pedido</button>' : ''}
    <button type="button" class="btn ghost" data-action="vaciar">Vaciar</button>
    <button type="button" class="btn" data-action="guardar" ${state.canOrder ? '' : 'disabled title="Este día no se puede pedir"'}>${ui.icon('check')} ${state.order ? 'Guardar cambios' : 'Guardar pedido'}</button>
  </div>`;
}

function calcularTotales() {
  let lineas = 0;
  let cajas = 0;
  let paquetes = 0;
  let unidades = 0;
  for (const item of state.items.values()) {
    if (item.cajas + item.paquetes + item.unidades > 0) {
      lineas += 1;
      cajas += item.cajas;
      paquetes += item.paquetes;
      unidades += item.unidades;
    }
  }
  return { lineas, cajas, paquetes, unidades };
}

function updatePedidoTotals() {
  const totals = calcularTotales();
  const set = (id, value) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  };
  set('sel-count', `${totals.lineas} ${totals.lineas === 1 ? 'artículo' : 'artículos'}`);
  set('tot-cajas', ui.fmtInt(totals.cajas));
  set('tot-paquetes', ui.fmtInt(totals.paquetes));
  set('tot-uds', ui.fmtInt(totals.unidades));

  const vaciar = viewEl.querySelector('[data-action="vaciar"]');
  if (vaciar) vaciar.disabled = totals.lineas === 0;

  viewEl.querySelectorAll('.art-row').forEach((row) => {
    const item = state.items.get(row.dataset.id);
    row.classList.toggle('is-selected', Boolean(item) && item.cajas + item.paquetes + item.unidades > 0);
  });

  viewEl.querySelectorAll('[data-eq]').forEach((el) => {
    const item = state.items.get(el.dataset.eq);
    const article = state.articleMap.get(el.dataset.eq);
    const factorCaja = Number(article?.unidadesPorCaja) || Number(item?.unidadesPorCaja) || 0;
    const factorPaquete = Number(article?.unidadesPorPaquete) || Number(item?.unidadesPorPaquete) || 0;
    const total = item
      ? (item.cajas || 0) * factorCaja + (item.paquetes || 0) * factorPaquete + (item.unidades || 0)
      : 0;
    el.textContent = total ? `= ${ui.fmtInt(total)} uds` : '';
    el.classList.toggle('hidden', !total);
  });

  viewEl.querySelectorAll('.cat-block').forEach((block) => {
    let articulos = 0;
    let cajas = 0;
    let paquetes = 0;
    let unidades = 0;
    block.querySelectorAll('.art-row').forEach((row) => {
      const item = state.items.get(row.dataset.id);
      if (item && item.cajas + item.paquetes + item.unidades > 0) {
        articulos += 1;
        cajas += item.cajas;
        paquetes += item.paquetes;
        unidades += item.unidades;
      }
    });
    const sub = block.querySelector('.cat-subtotal');
    if (sub) {
      sub.textContent = articulos
        ? `${articulos} art. · ${ui.fmtInt(cajas)} cajas · ${ui.fmtInt(paquetes)} paq. · ${ui.fmtInt(unidades)} uds`
        : '';
    }
  });
}

function setCantidad(id, field, value) {
  const item = state.items.get(id) || { cajas: 0, paquetes: 0, unidades: 0 };
  const next = { ...item, [field]: Math.max(0, Math.min(9999, Number(value) || 0)) };
  if (next.cajas + next.paquetes + next.unidades <= 0) {
    // Los artículos manuales se conservan a cero hasta que se quitan con «Quitar»,
    // para no perder el nombre al volver a aumentar la cantidad. Las notas también.
    if (item.custom || item.note) state.items.set(id, next);
    else state.items.delete(id);
  } else {
    state.items.set(id, next);
  }
  state.dirty = true;
}

function updateSaveState() {
  const label = document.getElementById('save-state');
  const dot = document.getElementById('save-dot');
  if (!label) return;
  if (state.dirty) {
    label.textContent = 'Cambios sin guardar';
    dot?.classList.add('warn');
  } else if (state.order) {
    label.textContent = `Guardado a las ${ui.fmtTime(state.order.updatedAt)}`;
    dot?.classList.remove('warn');
  } else {
    label.textContent = 'Sin guardar';
    dot?.classList.add('warn');
  }
}

async function guardarPedido(opciones = {}) {
  if (state.saving) return;
  const items = [...state.items.entries()].map(([articleId, item]) => {
    const base = {
      articleId,
      cajas: item.cajas,
      paquetes: item.paquetes,
      unidades: item.unidades,
      note: item.note || '',
    };
    if (item.custom) {
      base.custom = true;
      base.name = item.name;
    }
    return base;
  });

  if (!items.length && !state.order) {
    ui.toast('Añade alguna cantidad antes de guardar.', 'warn');
    return;
  }

  if (!state.canOrder && items.some((item) => item.cajas + item.paquetes + item.unidades > 0)) {
    ui.toast('Este día no se puede hacer pedido. Elige otro día en el calendario.', 'error');
    return;
  }

  if (!items.length && state.order) {
    const ok = await ui.confirmDialog({
      title: 'Vaciar el pedido',
      message: 'No hay ninguna cantidad. Se eliminará el pedido guardado de este día.',
      confirmText: 'Eliminar pedido',
    });
    if (!ok) return;
  }

  const requestedBy = state.requestedBy.trim();
  if (items.length && !requestedBy && !opciones.sinNombre) {
    let continuar = false;
    ui.openModal({
      title: 'Falta el nombre',
      body: `
        <p class="modal-text">No has indicado <strong>quién realiza el pedido</strong>.</p>
        <p class="modal-text">Puedes escribir un nombre o guardarlo igualmente. En economato aparecerá como «Sin especificar».</p>`,
      confirmText: 'Guardar sin nombre',
      cancelText: 'Escribir nombre',
      onSubmit: () => {
        continuar = true;
        guardarPedido({ sinNombre: true });
      },
      onClose: () => {
        if (continuar) return;
        const input = document.getElementById('realizado-por');
        if (input) {
          input.focus();
          input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      },
    });
    return;
  }
  state.requestedBy = requestedBy;

  state.saving = true;
  const button = viewEl.querySelector('[data-action="guardar"]');
  ui.setBusy(button, true);

  try {
    const response = await api.put(
      `/api/pedidos/${encodeURIComponent(state.catalog.department.id)}/${state.date}`,
      { items, requestedBy: state.requestedBy, notes: state.orderNotes },
    );
    state.order = response.order;
    state.orderNotes = response.order?.notes || '';
    state.dirty = false;
    if (response.order) {
      state.items = new Map();
      for (const item of response.order.items) {
        state.items.set(item.articleId, {
          cajas: item.cajas || 0,
          paquetes: item.paquetes || 0,
          unidades: item.unidades || 0,
          name: item.name,
          note: item.note || '',
          custom: Boolean(item.custom),
          unidadesPorCaja: item.unidadesPorCaja ?? null,
          unidadesPorPaquete: item.unidadesPorPaquete ?? null,
          modoPedido: item.modoPedido || 'ambos',
        });
      }
      ui.toast(`Pedido guardado: ${response.order.items.length} artículos.`);
    } else {
      state.items = new Map();
      ui.toast('Pedido vaciado.');
    }
    guardarNombre(state.requestedBy);
    updateSaveState();
    updatePedidoTotals();
    limpiarManualesHuerfanos();
    await cargarPedidosMes();
    renderPedido();
  } catch (error) {
    ui.toast(error.message, 'error');
  } finally {
    state.saving = false;
    ui.setBusy(button, false);
  }
}

async function vaciarPedido() {
  if (!state.items.size) return;
  const ok = await ui.confirmDialog({
    title: 'Vaciar cantidades',
    message: 'Se quitarán todas las cantidades de este pedido. No se guardará nada hasta que pulses «Guardar pedido».',
    confirmText: 'Vaciar',
  });
  if (!ok) return;

  state.items.clear();
  state.dirty = true;
  renderPedido();
  updateSaveState();
}

async function eliminarPedido() {
  if (!state.order) return;
  const ok = await ui.confirmDialog({
    title: 'Eliminar pedido',
    message: 'Se borrará el pedido guardado de este día para tu departamento. Esta acción no se puede deshacer.',
    confirmText: 'Eliminar pedido',
  });
  if (!ok) return;
  try {
    await api.put(
      `/api/pedidos/${encodeURIComponent(state.user.departmentId)}/${state.date}`,
      { requestedBy: state.requestedBy, notes: '', items: [] },
    );
    state.order = null;
    state.items = new Map();
    state.orderNotes = '';
    state.dirty = false;
    await cargarPedidosMes();
    renderPedido();
    updateSaveState();
    ui.toast('Pedido eliminado.');
  } catch (error) {
    ui.toast(error.message, 'error');
  }
}

/* ---------------------------------------------------------- artículos manuales */

function nombreGuardado() {
  try {
    return localStorage.getItem(claveNombre()) || '';
  } catch {
    return '';
  }
}

function guardarNombre(value) {
  try {
    localStorage.setItem(claveNombre(), value || '');
  } catch {
    /* almacenamiento no disponible */
  }
}

function claveNombre() {
  return `economato.realizadoPor.${state.user?.departmentId || 'general'}`;
}

function slugifyNombre(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
}

function abrirModalManual() {
  const body = `
    <div class="field">
      <label for="manual-name">Nombre del artículo</label>
      <input id="manual-name" name="name" required maxlength="120" placeholder="Ej.: LECHE DE ALMENDRA 1 L">
    </div>
    <div class="field-row">
      <div class="field">
        <label for="manual-cajas">Cajas</label>
        <input id="manual-cajas" name="cajas" type="number" min="0" max="9999" inputmode="numeric" value="0">
      </div>
      <div class="field">
        <label for="manual-paquetes">Paquetes</label>
        <input id="manual-paquetes" name="paquetes" type="number" min="0" max="9999" inputmode="numeric" value="0">
      </div>
      <div class="field">
        <label for="manual-unidades">Unidades</label>
        <input id="manual-unidades" name="unidades" type="number" min="0" max="9999" inputmode="numeric" value="0">
      </div>
    </div>
    <p class="hint">Se añadirá a este pedido bajo «Añadidos manualmente» y aparecerá en la hoja de economato y en el resumen. No se crea en el catálogo.</p>`;

  ui.openModal({
    title: 'Añadir artículo no listado',
    subtitle: state.catalog.department.name,
    body,
    confirmText: 'Añadir al pedido',
    onSubmit: (formData) => {
      const name = String(formData.get('name') || '').trim();
      const cajas = Math.max(0, Number.parseInt(formData.get('cajas'), 10) || 0);
      const paquetes = Math.max(0, Number.parseInt(formData.get('paquetes'), 10) || 0);
      const unidades = Math.max(0, Number.parseInt(formData.get('unidades'), 10) || 0);
      if (!name) throw new Error('Escribe el nombre del artículo.');
      if (cajas + paquetes + unidades <= 0) throw new Error('Indica al menos una caja, un paquete o una unidad.');

      const id = `manual-${slugifyNombre(name) || Date.now().toString(36)}`;
      const existing = state.items.get(id);
      if (existing) {
        state.items.set(id, {
          ...existing,
          name,
          custom: true,
          cajas: existing.cajas + cajas,
          paquetes: (existing.paquetes || 0) + paquetes,
          unidades: existing.unidades + unidades,
        });
      } else {
        state.items.set(id, { cajas, paquetes, unidades, name, custom: true });
      }
      state.search = '';
      state.dirty = true;
      renderPedido();
      updateSaveState();
      requestAnimationFrame(() => {
        viewEl.querySelector('.cat-block.is-manual')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      ui.toast('Artículo añadido al pedido.');
    },
  });
}

function abrirModalNota(id) {
  const item = state.items.get(id);
  const article = state.articleMap.get(id);
  const name = item?.name || article?.name || 'Artículo';
  const body = `
    <div class="field">
      <label for="nota-articulo">Nota para este artículo</label>
      <textarea id="nota-articulo" name="note" maxlength="200" rows="3" placeholder="Ej.: sin hielo, para el evento del sábado…">${ui.esc(item?.note || '')}</textarea>
    </div>
    <p class="hint">Solo se guardará si escribes algo. La nota viaja con la cantidad del artículo; si no hay cantidad, no entra en el pedido.</p>`;
  ui.openModal({
    title: 'Nota del artículo',
    subtitle: name,
    body,
    confirmText: 'Guardar nota',
    onSubmit: (formData) => {
      const note = String(formData.get('note') || '').trim().slice(0, 200);
      const current = state.items.get(id) || {
        cajas: 0,
        paquetes: 0,
        unidades: 0,
        name,
        custom: id.startsWith('manual-'),
      };
      if (!note) {
        if (current.cajas + current.paquetes + current.unidades <= 0 && !current.custom) {
          state.items.delete(id);
        } else {
          state.items.set(id, { ...current, note: '' });
        }
      } else {
        state.items.set(id, { ...current, note });
      }
      state.dirty = true;
      renderPedido();
      updateSaveState();
    },
  });
}

function quitarManual(id) {
  if (!state.items.has(id)) return;
  state.items.delete(id);
  state.dirty = true;
  renderPedido();
  updateSaveState();
  ui.toast('Artículo quitado del pedido.');
}

function limpiarManualesHuerfanos() {
  viewEl.querySelectorAll('.art-row[data-id^="manual-"]').forEach((row) => {
    if (!state.items.has(row.dataset.id)) row.remove();
  });
  const block = viewEl.querySelector('.cat-block.is-manual');
  if (block && !block.querySelector('.art-row')) block.remove();
  updatePedidoTotals();
}

function applySearch() {
  const term = state.search.trim().toLowerCase();
  let visibleTotal = 0;

  viewEl.querySelectorAll('.cat-block').forEach((block) => {
    let visible = 0;
    block.querySelectorAll('.art-row').forEach((row) => {
      const match = !term || row.dataset.search.includes(term);
      row.classList.toggle('hidden', !match);
      if (match) visible += 1;
    });
    block.classList.toggle('hidden', visible === 0);
    visibleTotal += visible;
  });

  const empty = document.getElementById('search-empty');
  if (empty) empty.classList.toggle('hidden', !(term && visibleTotal === 0));
}

function printUrlDept() {
  const params = new URLSearchParams({
    fecha: state.date,
    departamento: state.catalog?.department?.id || state.user.departmentId || '',
    auto: '1',
  });
  return `print.html?tipo=dia&${params.toString()}`;
}

function cambiarFecha(nueva) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nueva)) {
    const input = document.getElementById('fecha');
    if (input) input.value = state.date;
    return;
  }
  if (nueva === state.date) return;
  if (state.dirty && !window.confirm('Tienes cambios sin guardar. ¿Quieres descartarlos?')) {
    const input = document.getElementById('fecha');
    if (input) input.value = state.date;
    return;
  }
  state.date = nueva;
  state.dirty = false;
  if (state.view === 'dia') loadDia();
  else loadPedido();
}

function desplazarDia(dateStr, delta) {
  const date = new Date(`${dateStr}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/* ======================================================================
   DÍA DE ECONOMATO
   ====================================================================== */

async function loadDia() {
  state.view = 'dia';
  state.dirty = false;
  setNav('dia');
  viewEl.innerHTML = loadingHtml('Cargando pedidos del día…');

  try {
    const month = state.date.slice(0, 7);
    const [data, monthData] = await Promise.all([
      api.get(`/api/pedidos?fecha=${state.date}&departamento=${encodeURIComponent(state.diaDept)}`),
      api.get(`/api/resumen?mes=${month}&departamento=${encodeURIComponent(state.diaDept)}`),
    ]);
    if (state.view !== 'dia') return;
    state.dia = data;
    state.diaMonthOrders = monthData.pedidos || [];
    renderDia();
  } catch (error) {
    viewEl.innerHTML = errorHtml(error);
  }
}

function renderCalendarioDia() {
  const month = state.date.slice(0, 7);
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const offset = (first.getUTCDay() + 6) % 7;
  const counts = new Map();
  for (const order of state.diaMonthOrders || []) {
    counts.set(order.date, (counts.get(order.date) || 0) + 1);
  }
  const monthLabel = ui.fmtMes(month);
  const monthTitle = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);
  const cells = [];
  for (let i = 0; i < offset; i += 1) cells.push('<span class="cal-empty"></span>');
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, '0')}`;
    const count = counts.get(date) || 0;
    const selected = date === state.date;
    cells.push(`<button type="button" class="cal-day ${count ? 'has-orders' : ''} ${selected ? 'is-selected' : ''}" data-action="abrir-dia" data-date="${date}" title="${count ? `${count} pedido${count === 1 ? '' : 's'}` : 'Sin pedidos'}">
      <span>${day}</span>${count ? `<i class="cal-count">${count}</i>` : ''}
    </button>`);
  }
  return `<div class="panel day-calendar">
    <div class="cal-head">
      <strong>${ui.esc(monthTitle)}</strong>
      <span>${counts.size} día${counts.size === 1 ? '' : 's'} con pedido</span>
    </div>
    <div class="cal-dows">${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grid">${cells.join('')}</div>
    <div class="cal-legend"><span class="cal-legend-dot"></span> Días con pedido</div>
  </div>`;
}

function renderDia() {
  const { orders } = state.dia;
  const totals = orders.reduce(
    (acc, order) => {
      acc.cajas += order.totals.cajas;
      acc.paquetes += order.totals.paquetes || 0;
      acc.unidades += order.totals.unidades;
      return acc;
    },
    { cajas: 0, paquetes: 0, unidades: 0 },
  );

  const printAll = `print.html?tipo=dia&${new URLSearchParams({
    fecha: state.date,
    departamento: state.diaDept,
    auto: '1',
  }).toString()}`;
  const printAllLabel = state.diaDept === 'todos' ? 'Imprimir todo' : 'Imprimir';

  viewEl.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Economato</p>
        <h1>Pedidos del día</h1>
        <p class="sub">${ui.esc(ui.fmtDateLong(state.date))} · ${orders.length} ${orders.length === 1 ? 'departamento' : 'departamentos'} · ${ui.fmtInt(totals.cajas)} cajas · ${ui.fmtInt(totals.paquetes)} paq. · ${ui.fmtInt(totals.unidades)} uds</p>
      </div>
      <div class="head-actions">
        <a class="btn ghost" href="${printAll}" target="_blank" rel="noopener" ${orders.length ? '' : 'aria-disabled="true"'}>${ui.icon('printer')} ${printAllLabel}</a>
      </div>
    </div>

    <div class="panel toolbar">
      <div class="toolbar-group date-nav">
        <button type="button" class="icon-btn" data-action="prev-day" title="Día anterior" aria-label="Día anterior">${ui.icon('chevron-left')}</button>
        <input type="date" id="fecha" value="${state.date}" aria-label="Fecha">
        <button type="button" class="icon-btn" data-action="next-day" title="Día siguiente" aria-label="Día siguiente">${ui.icon('chevron-right')}</button>
      </div>
      <select class="select" id="dia-dept" aria-label="Departamento">
        <option value="todos" ${state.diaDept === 'todos' ? 'selected' : ''}>Todos los departamentos</option>
        ${state.departments
          .map(
            (d) =>
              `<option value="${ui.esc(d.id)}" ${state.diaDept === d.id ? 'selected' : ''}>${ui.esc(d.name)}</option>`,
          )
          .join('')}
      </select>
      <div class="toolbar-spacer"></div>
      <div class="toolbar-meta">Solo se muestran artículos con cantidad</div>
    </div>

    ${renderCalendarioDia()}

    ${
      orders.length
        ? `<div class="order-stack">${orders.map(renderOrderCard).join('')}</div>`
        : emptyHtml(
            'Todavía no hay pedidos',
            `No hay pedidos guardados para el ${ui.fmtDateLong(state.date)}. Aparecerán aquí en cuanto los departamentos guarden sus cantidades.`,
          )
    }`;
}

function renderOrderCard(order) {
  const groups = [];
  let current;
  for (const item of order.items) {
    if (!groups.length || item.category !== current) {
      groups.push({ category: item.category, color: item.categoryColor || null, items: [] });
      current = item.category;
    }
    groups[groups.length - 1].items.push(item);
  }

  const printHref = `print.html?tipo=dia&${new URLSearchParams({
    fecha: state.date,
    departamento: order.departmentId,
    auto: '1',
  }).toString()}`;

  return `<section class="panel order-card">
    <div class="order-head">
      <div>
        <h2>${ui.esc(order.departmentName)}</h2>
        <p>Realizado por <strong>${ui.esc(order.requestedBy || 'Sin especificar')}</strong> · ${order.items.length} artículos · actualizado a las ${ui.fmtTime(order.updatedAt)}</p>
      </div>
      <div class="spacer"></div>
      <a class="btn ghost sm" href="${printHref}" target="_blank" rel="noopener">${ui.icon('printer')} Imprimir</a>
    </div>
    <table class="mini-table">
      <thead>
        <tr><th>Producto</th><th class="num">Cajas</th><th class="num">Paq.</th><th class="num">Uds</th><th class="num">Total uds</th></tr>
      </thead>
      <tbody>
        ${groups
          .map(
            (group) =>
              `${group.category ? `<tr class="cat-row" style="${group.color ? `border-left:3px solid ${ui.esc(group.color)}` : ''}"><td colspan="5">${ui.esc(group.category)}</td></tr>` : ''}${group.items
                .map((item) => {
                  const factorCaja = Number(item.unidadesPorCaja) || 0;
                  const factorPaquete = Number(item.unidadesPorPaquete) || 0;
                  const total =
                    (item.cajas || 0) * factorCaja +
                    (item.paquetes || 0) * factorPaquete +
                    (item.unidades || 0);
                  return `<tr>
                    <td>${ui.esc(item.name)}${item.note ? `<div class="item-note">${ui.esc(item.note)}</div>` : ''}</td>
                    <td class="num">${item.cajas || '—'}</td>
                    <td class="num">${item.paquetes || '—'}</td>
                    <td class="num">${item.unidades || '—'}</td>
                    <td class="num">${total || '—'}</td>
                  </tr>`;
                })
                .join('')}`,
          )
          .join('')}
      </tbody>
    </table>
    ${order.notes ? `<p class="order-note">Notas para economato: ${ui.esc(order.notes)}</p>` : ''}
    <div class="order-foot">
      <span>${order.items.length} artículos</span>
      <span><b>${ui.fmtInt(order.totals.cajas)}</b> cajas</span>
      <span><b>${ui.fmtInt(order.totals.paquetes || 0)}</b> paq.</span>
      <span><b>${ui.fmtInt(order.totals.unidades)}</b> uds</span>
    </div>
  </section>`;
}

/* ======================================================================
   RESUMEN MENSUAL
   ====================================================================== */

async function loadResumen() {
  state.view = 'resumen';
  state.dirty = false;
  setNav('resumen');
  viewEl.innerHTML = loadingHtml('Calculando resumen…');

  try {
    const data = await api.get(
      `/api/resumen?mes=${state.mes}&departamento=${encodeURIComponent(state.resumenDept)}`,
    );
    if (state.view !== 'resumen') return;
    state.resumen = data;
    renderResumen();
  } catch (error) {
    viewEl.innerHTML = errorHtml(error);
  }
}

async function descargarCsv() {
  try {
    const contenido = await api.text(
      `/api/resumen.csv?mes=${state.mes}&departamento=${encodeURIComponent(state.resumenDept)}`,
    );
    const blob = new Blob([contenido], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `pedidos-${state.mes}.csv`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    ui.toast('CSV descargado.');
  } catch (error) {
    ui.toast(error.message, 'error');
  }
}

function renderResumen() {
  const data = state.resumen;
  const isAdmin = state.user.role === 'admin';
  const printHref = `print.html?tipo=resumen&${new URLSearchParams({
    mes: state.mes,
    departamento: state.resumenDept,
    auto: '1',
  }).toString()}`;

  let detalle = '';
  if (data.articulos.length) {
    let deptActual;
    let catActual;
    const rows = data.articulos
      .map((article) => {
        let extra = '';
        if (article.departmentId !== deptActual) {
          deptActual = article.departmentId;
          catActual = undefined;
          extra += `<tr class="group-row"><td colspan="5">${ui.esc(article.departmentName)}</td></tr>`;
        }
        if (article.category !== catActual) {
          catActual = article.category;
          extra += `<tr class="sub-row"><td colspan="5">${ui.esc(article.category || 'General')}</td></tr>`;
        }
        return `${extra}<tr>
          <td>${ui.esc(article.name)}</td>
          <td class="num">${ui.fmtInt(article.cajas)}</td>
          <td class="num">${ui.fmtInt(article.paquetes || 0)}</td>
          <td class="num">${ui.fmtInt(article.unidades)}</td>
          <td class="num">${article.pedidos}</td>
        </tr>`;
      })
      .join('');
    detalle = `<div class="panel table-wrap">
      <table class="data">
        <thead><tr><th>Producto</th><th class="num">Cajas</th><th class="num">Paq.</th><th class="num">Uds</th><th class="num">Veces</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  } else {
    detalle = emptyHtml('Sin pedidos este mes', 'Cuando se guarden pedidos aparecerá aquí el sumatorio mensual.');
  }

  const pedidos = data.pedidos || [];
  const pedidosHtml = pedidos.length
    ? `<div class="section-title"><h2>Pedidos guardados</h2><span class="rule"></span></div>
       <div class="panel table-wrap">
         <table class="data">
           <thead><tr><th>Fecha</th>${isAdmin ? '<th>Departamento</th>' : ''}<th>Realizado por</th><th class="num">Artículos</th><th class="num">Cajas</th><th class="num">Paq.</th><th class="num">Uds</th><th>Notas</th><th></th></tr></thead>
           <tbody>
             ${pedidos
               .map(
                 (order) => `<tr>
                   <td><strong>${ui.fmtDate(order.date)}</strong></td>
                   ${isAdmin ? `<td>${ui.esc(order.departmentName)}</td>` : ''}
                   <td>${ui.esc(order.requestedBy || 'Sin especificar')}</td>
                   <td class="num">${ui.fmtInt(order.lineas)}</td>
                   <td class="num">${ui.fmtInt(order.cajas)}</td>
                   <td class="num">${ui.fmtInt(order.paquetes || 0)}</td>
                   <td class="num">${ui.fmtInt(order.unidades)}</td>
                   <td>${order.notes ? ui.esc(order.notes.slice(0, 60)) : '—'}</td>
                   <td><button type="button" class="btn ghost sm" data-action="abrir-pedido" data-date="${ui.esc(order.date)}">Ver</button></td>
                 </tr>`,
               )
               .join('')}
           </tbody>
         </table>
       </div>`
    : '';

  viewEl.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">${isAdmin ? 'Economato' : ui.esc(state.user.name)}</p>
        <h1>Resumen mensual</h1>
        <p class="sub">Sumatorio de todo lo pedido en ${ui.esc(ui.fmtMes(state.mes))}. Incluye únicamente los pedidos guardados.</p>
      </div>
      <div class="head-actions">
        <button type="button" class="btn ghost" data-action="csv">${ui.icon('download')} CSV</button>
        <a class="btn ghost" href="${printHref}" target="_blank" rel="noopener">${ui.icon('printer')} Imprimir</a>
      </div>
    </div>

    <div class="panel toolbar">
      <div class="toolbar-group date-nav">
        <input type="month" id="resumen-mes" value="${state.mes}" aria-label="Mes">
      </div>
      ${
        isAdmin
          ? `<select class="select" id="resumen-dept" aria-label="Departamento">
              <option value="todos" ${state.resumenDept === 'todos' ? 'selected' : ''}>Todos los departamentos</option>
              ${state.departments
                .map(
                  (d) =>
                    `<option value="${ui.esc(d.id)}" ${state.resumenDept === d.id ? 'selected' : ''}>${ui.esc(d.name)}</option>`,
                )
                .join('')}
            </select>`
          : ''
      }
      <div class="toolbar-spacer"></div>
      <div class="toolbar-meta">${data.totales.pedidos} pedidos · ${data.totales.lineas} líneas</div>
    </div>

    <div class="stat-grid">
      <div class="stat-card"><div class="stat-label">Pedidos</div><div class="stat-value">${ui.fmtInt(data.totales.pedidos)}</div><div class="stat-hint">Guardados en el mes</div></div>
      <div class="stat-card c2"><div class="stat-label">Artículos distintos</div><div class="stat-value">${ui.fmtInt(data.totales.articulos)}</div><div class="stat-hint">Referencias pedidas</div></div>
      <div class="stat-card c3"><div class="stat-label">Cajas</div><div class="stat-value">${ui.fmtInt(data.totales.cajas)}</div><div class="stat-hint">Total del mes</div></div>
      <div class="stat-card c4"><div class="stat-label">Paquetes</div><div class="stat-value">${ui.fmtInt(data.totales.paquetes || 0)}</div><div class="stat-hint">Total del mes</div></div>
      <div class="stat-card c5"><div class="stat-label">Unidades</div><div class="stat-value">${ui.fmtInt(data.totales.unidades)}</div><div class="stat-hint">Total del mes</div></div>
    </div>

    ${pedidosHtml}

    ${
      data.departamentos.length
        ? `<div class="section-title"><h2>Totales por departamento</h2><span class="rule"></span></div>
           <div class="panel table-wrap">
             <table class="data">
               <thead><tr><th>Departamento</th><th class="num">Pedidos</th><th class="num">Líneas</th><th class="num">Cajas</th><th class="num">Paq.</th><th class="num">Uds</th></tr></thead>
               <tbody>${data.departamentos
                 .map(
                   (d) => `<tr>
                     <td>${ui.esc(d.name)}</td>
                     <td class="num">${ui.fmtInt(d.pedidos)}</td>
                     <td class="num">${ui.fmtInt(d.lineas)}</td>
                     <td class="num">${ui.fmtInt(d.cajas)}</td>
                     <td class="num">${ui.fmtInt(d.paquetes || 0)}</td>
                     <td class="num">${ui.fmtInt(d.unidades)}</td>
                   </tr>`,
                 )
                 .join('')}</tbody>
             </table>
           </div>`
        : ''
    }

    <div class="section-title"><h2>Detalle de artículos</h2><span class="rule"></span></div>
    ${detalle}`;
}

/* ======================================================================
   ADMINISTRACIÓN / CATÁLOGO
   ====================================================================== */

const ADMIN_TABS = [
  ['articulos', 'Artículos'],
  ['categorias', 'Categorías'],
  ['nombres', 'Unificar'],
  ['calendario', 'Calendario'],
  ['usuarios', 'Usuarios'],
];

async function loadAdmin(tab) {
  const activeTab = ADMIN_TABS.some(([id]) => id === tab) ? tab : 'articulos';
  state.view = 'admin';
  state.dirty = false;
  state.adminTab = activeTab;
  setNav('admin');
  viewEl.innerHTML = loadingHtml('Cargando catálogo…');

  try {
    if (activeTab === 'usuarios') {
      state.adminUsers = await api.get('/api/admin/usuarios');
    } else if (activeTab === 'nombres') {
      state.adminNombres = await api.get('/api/admin/nombres');
    } else if (activeTab === 'calendario') {
      state.adminCalendario = await api.get('/api/admin/calendario');
      state.adminCalMonth = state.adminCalMonth || state.today.slice(0, 7);
      state.adminCalDate = state.adminCalDate || state.today;
    } else {
      state.adminData = await api.get(
        `/api/admin/catalogo?departamento=${encodeURIComponent(state.adminDept)}`,
      );
      state.adminDept = state.adminData.department.id;
    }
    if (state.view !== 'admin') return;
    renderAdmin();
    if (state.adminTab === 'articulos') aplicarBusquedaAdmin();
  } catch (error) {
    viewEl.innerHTML = errorHtml(error);
  }
}

function renderAdmin() {
  const isUsers = state.adminTab === 'usuarios';
  const isNombres = state.adminTab === 'nombres';
  const isCalendar = state.adminTab === 'calendario';
  const department = state.adminData?.department;

  viewEl.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Economato</p>
        <h1>Catálogo y usuarios</h1>
        <p class="sub">Mantén al día los artículos de cada departamento, sus categorías y las credenciales de acceso.</p>
      </div>
    </div>

    <div class="subtabs">
      ${ADMIN_TABS.map(
        ([id, label]) =>
          `<a href="#/admin/${id}" class="${state.adminTab === id ? 'active' : ''}">${label}</a>`,
      ).join('')}
    </div>

    ${
      isUsers
        ? renderAdminUsuarios()
        : isNombres
          ? renderAdminNombres()
          : isCalendar
            ? renderAdminCalendario()
            : renderAdminCatalogo(department)
    }`;
}

function renderAdminCatalogo(department) {
  const isArticles = state.adminTab === 'articulos';
  const categories = state.adminData.categories;
  const articles = state.adminData.articles;

  const formatoArticulo = (article) => {
    const modo = article.modoPedido || 'ambos';
    const partes = [];
    if (article.unidadesPorCaja) partes.push(`Caja ${article.unidadesPorCaja} uds`);
    if (article.unidadesPorPaquete) partes.push(`Paquete ${article.unidadesPorPaquete} uds`);
    if (modo === 'unidades') partes.push('Solo unidades');
    else if (modo === 'paquetes') partes.push('Solo paquetes');
    else if (modo === 'cajas') partes.push('Solo cajas');
    return partes.length ? partes.join(' · ') : '—';
  };

  const deptSelect = `<select class="select" id="admin-dept" aria-label="Departamento">
    ${state.departments
      .map(
        (d) =>
          `<option value="${ui.esc(d.id)}" ${department.id === d.id ? 'selected' : ''}>${ui.esc(d.name)}</option>`,
      )
      .join('')}
  </select>`;

  const toolbar = `<div class="admin-toolbar">
    ${deptSelect}
    ${
      isArticles
        ? `<div class="search-box">
            ${ui.icon('search')}
            <input type="search" id="admin-buscar" placeholder="Buscar artículo…" value="${ui.esc(state.adminSearch)}" autocomplete="off">
          </div>`
        : ''
    }
    <div class="spacer"></div>
    <button type="button" class="btn" data-action="${isArticles ? 'nuevo-articulo' : 'nueva-categoria'}">
      ${ui.icon('plus')} ${isArticles ? 'Nuevo artículo' : 'Nueva categoría'}
    </button>
  </div>`;

  if (isArticles) {
    if (!articles.length) {
      return `${toolbar}${emptyHtml('Sin artículos', 'Añade el primer artículo de este departamento con el botón «Nuevo artículo».')}`;
    }
    const rows = articles
      .map((article) => {
        const category = categories.find((c) => c.id === article.categoryId);
        return `<tr class="${article.active ? '' : 'is-hidden'}" data-search="${ui.esc(article.name.toLowerCase())}">
          <td>${ui.esc(article.name)}</td>
          <td>${
            category
              ? `<span class="badge"><span class="cat-dot" style="background:${ui.esc(category.color || '#2f6b4f')}"></span>${ui.esc(category.name)}</span>`
              : '<span class="muted" style="color:var(--muted)">—</span>'
          }</td>
          <td>${ui.esc(formatoArticulo(article))}</td>
          <td>${article.stockText ? ui.esc(article.stockText) : '—'}</td>
          <td>${article.active ? '<span class="badge ok">Activo</span>' : '<span class="badge off">Oculto</span>'}</td>
          <td>
            <div class="actions">
              <button type="button" class="icon-btn" data-action="editar-articulo" data-id="${ui.esc(article.id)}" title="Editar">${ui.icon('edit')}</button>
              <button type="button" class="icon-btn" data-action="toggle-articulo" data-id="${ui.esc(article.id)}" title="${article.active ? 'Ocultar' : 'Mostrar'}">${ui.icon(article.active ? 'eyeOff' : 'eye')}</button>
              <button type="button" class="icon-btn danger" data-action="borrar-articulo" data-id="${ui.esc(article.id)}" title="Eliminar">${ui.icon('trash')}</button>
            </div>
          </td>
        </tr>`;
      })
      .join('');

    return `${toolbar}
      <div class="panel table-wrap">
        <table class="admin-table">
          <thead><tr><th>Producto</th><th>Categoría</th><th>Formato</th><th>Stock teórico</th><th>Estado</th><th style="text-align:right">Acciones</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  if (!categories.length) {
    return `${toolbar}${emptyHtml('Sin categorías', 'Las categorías organizan el pedido. Crea la primera con el botón «Nueva categoría».')}`;
  }

  const rows = categories
    .map(
      (category) => `<tr>
        <td><span class="cat-dot" style="background:${ui.esc(category.color || '#2f6b4f')}"></span>${ui.esc(category.name)}</td>
        <td>${category.articles}</td>
        <td>
          <div class="actions">
            <button type="button" class="icon-btn" data-action="editar-categoria" data-id="${ui.esc(category.id)}" title="Editar">${ui.icon('edit')}</button>
            <button type="button" class="icon-btn danger" data-action="borrar-categoria" data-id="${ui.esc(category.id)}" title="Eliminar">${ui.icon('trash')}</button>
          </div>
        </td>
      </tr>`,
    )
    .join('');

  return `${toolbar}
    <div class="panel table-wrap">
      <table class="admin-table">
        <thead><tr><th>Categoría</th><th>Artículos</th><th style="text-align:right">Acciones</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function formatoArticuloTexto(article) {
  const modo = article.modoPedido || 'ambos';
  const partes = [];
  if (article.unidadesPorCaja) partes.push(`Caja ${article.unidadesPorCaja} uds`);
  if (article.unidadesPorPaquete) partes.push(`Paquete ${article.unidadesPorPaquete} uds`);
  if (modo === 'unidades') partes.push('Solo unidades');
  else if (modo === 'paquetes') partes.push('Solo paquetes');
  else if (modo === 'cajas') partes.push('Solo cajas');
  return partes.length ? partes.join(' · ') : '—';
}

function renderAdminNombres() {
  const data = state.adminNombres;
  if (!data) return emptyHtml('Cargando…', 'Leyendo nombres del catálogo.');

  const groups = data.groups || [];
  const kept = Number(data.variantesMantenidas) || 0;
  const keptPanel = kept
    ? `<div class="panel unify-note">
        <strong>${kept} grupo${kept === 1 ? '' : 's'} marcado${kept === 1 ? '' : 's'} como variantes diferentes.</strong>
        <p>No se volverán a proponer. Si quieres revisarlos de nuevo, restáuralos.</p>
        <button type="button" class="btn ghost sm" data-action="restaurar-variantes">Volver a mostrar las variantes mantenidas</button>
      </div>`
    : '';
  const intro = `<div class="panel unify-note">
    <strong>Herramienta temporal para unificar nombres.</strong>
    <p>Revisa cada grupo: marca solo los artículos que sean el mismo producto, escribe el nombre definitivo y aplica.
    Si son productos diferentes, pulsa <b>Mantener las diferentes variantes</b>. Si un artículo no aparece en ningún grupo, cámbialo desde <b>Artículos</b>.
    Los formatos se vuelven a tomar de Roland Garros al aplicar.</p>
  </div>${keptPanel}`;

  if (!groups.length) {
    return `${intro}${emptyHtml('Sin coincidencias pendientes', 'No se han encontrado nombres parecidos que necesiten revisión.')}`;
  }

  const cards = groups
    .map(
      (group, index) => `<section class="panel unify-group" data-group="${index}">
        <div class="unify-head">
          <div>
            <h3>${group.articles.length} artículos con nombres parecidos</h3>
            <p>Desmarca los que no sean el mismo producto.</p>
          </div>
          <span class="badge">${ui.esc(group.articles[0]?.departmentName || '')}…</span>
        </div>
        <div class="field">
          <label for="unify-name-${index}">Nombre unificado</label>
          <input id="unify-name-${index}" class="unify-name" maxlength="120" value="${ui.esc(group.suggestedName)}">
        </div>
        <div class="table-wrap">
          <table class="admin-table">
            <thead><tr><th style="width:34px"></th><th>Departamento</th><th>Categoría</th><th>Nombre actual</th><th>Formato</th></tr></thead>
            <tbody>
              ${group.articles
                .map(
                  (article) => `<tr>
                    <td><input type="checkbox" class="unify-check" data-id="${ui.esc(article.id)}" checked aria-label="Incluir ${ui.esc(article.name)}"></td>
                    <td>${ui.esc(article.departmentName)}</td>
                    <td>${ui.esc(article.categoryName || 'General')}</td>
                    <td>${ui.esc(article.name)}</td>
                    <td>${ui.esc(formatoArticuloTexto(article))}</td>
                  </tr>`,
                )
                .join('')}
            </tbody>
          </table>
        </div>
        <div class="unify-actions">
          <button type="button" class="btn" data-action="unificar-grupo" data-group="${index}">Aplicar nombre a los seleccionados</button>
          <button type="button" class="btn ghost" data-action="mantener-variantes" data-signature="${ui.esc(group.signature)}">Mantener las diferentes variantes</button>
        </div>
      </section>`,
    )
    .join('');

  return `${intro}${cards}`;
}

async function unificarGrupo(target) {
  const card = target.closest('.unify-group');
  if (!card) return;
  const input = card.querySelector('.unify-name');
  const name = String(input?.value || '').trim();
  const ids = [...card.querySelectorAll('.unify-check:checked')].map((el) => el.dataset.id);
  if (!name) return ui.toast('Escribe el nombre unificado.', 'error');
  if (!ids.length) return ui.toast('Selecciona al menos un artículo.', 'error');
  const ok = await ui.confirmDialog({
    title: 'Unificar nombres',
    message: `Se cambiará el nombre de <b>${ids.length}</b> artículos a «${ui.esc(name)}». Los pedidos ya guardados no cambian.`,
    confirmText: 'Aplicar nombre',
  });
  if (!ok) return;
  target.disabled = true;
  try {
    const result = await api.post('/api/admin/unificar-nombres', { ids, name });
    ui.toast(`${result.count} artículos unificados como «${name}».`);
    await loadAdmin('nombres');
  } catch (error) {
    target.disabled = false;
    ui.toast(error.message, 'error');
  }
}

async function mantenerVariantes(target) {
  const signature = target.dataset.signature || '';
  if (!signature) return ui.toast('No se ha identificado el grupo.', 'error');
  target.disabled = true;
  try {
    await api.post('/api/admin/mantener-variantes', { signature });
    ui.toast('Se mantendrán como productos diferentes.');
    await loadAdmin('nombres');
  } catch (error) {
    target.disabled = false;
    ui.toast(error.message, 'error');
  }
}

async function restaurarVariantes(target) {
  target.disabled = true;
  try {
    await api.post('/api/admin/restaurar-variantes', {});
    ui.toast('Variantes restauradas.');
    await loadAdmin('nombres');
  } catch (error) {
    target.disabled = false;
    ui.toast(error.message, 'error');
  }
}

function renderAdminCalendario() {
  const data = state.adminCalendario;
  if (!data) return emptyHtml('Cargando…', 'Leyendo el calendario de economato.');
  const calendar = normalizarCalendario(data.calendar);
  const month = state.adminCalMonth || state.today.slice(0, 7);
  const selected = state.adminCalDate || state.today;
  const days = calendarioMes(month, calendar);
  const [year, monthNumber] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, monthNumber - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const monthLabel = ui.fmtMes(month);
  const monthTitle = monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);
  const selectedDay = days.find((day) => day.date === selected);
  const working = selectedDay?.exception ? selectedDay.exception.working : esDiaServicio(selected, calendar);
  const note = selectedDay?.note || '';
  const cells = [];
  for (let i = 0; i < offset; i += 1) cells.push('<span class="cal-empty"></span>');
  for (const day of days) {
    cells.push(`<button type="button" class="admin-cal-day ${day.service ? 'service' : 'no-service'} ${day.date === selected ? 'is-selected' : ''} ${day.exception ? 'has-exception' : ''}" data-action="cal-seleccionar" data-date="${day.date}" title="${ui.esc(day.note || (day.service ? 'Economato trabaja' : 'Economato no trabaja'))}">
      <span>${day.day}</span>${day.exception ? '<i class="pedido-note">!</i>' : ''}
    </button>`);
  }
  const exceptions = days.filter((day) => day.exception);
  return `<div class="panel admin-calendar-panel">
    <div class="cal-head">
      <button type="button" class="icon-btn" data-action="cal-mes-prev" aria-label="Mes anterior">${ui.icon('chevron-left')}</button>
      <strong>${ui.esc(monthTitle)}</strong>
      <button type="button" class="icon-btn" data-action="cal-mes-next" aria-label="Mes siguiente">${ui.icon('chevron-right')}</button>
    </div>
    <div class="cal-dows">${['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => `<span>${d}</span>`).join('')}</div>
    <div class="cal-grid">${cells.join('')}</div>
    <div class="cal-legend">
      <span class="cal-legend-dot ok"></span> Trabaja
      <span class="cal-legend-dot no"></span> No trabaja
      <span class="cal-legend-dot"></span> Excepción con nota
    </div>
  </div>

  <div class="panel admin-calendar-form">
    <div class="field-row">
      <div class="field">
        <label for="cal-date">Fecha</label>
        <input id="cal-date" type="date" value="${ui.esc(selected)}">
      </div>
      <div class="field">
        <label for="cal-working">¿Economato trabaja?</label>
        <select id="cal-working">
          <option value="1" ${working ? 'selected' : ''}>Sí, hay servicio</option>
          <option value="0" ${!working ? 'selected' : ''}>No, no hay servicio</option>
        </select>
      </div>
    </div>
    <div class="field">
      <label for="cal-note">Nota para los departamentos</label>
      <input id="cal-note" maxlength="200" value="${ui.esc(note)}" placeholder="Ej.: Festivo; puente con servicio;...">
    </div>
    <div class="unify-actions">
      <button type="button" class="btn" data-action="guardar-calendario">Guardar este día</button>
      <button type="button" class="btn ghost" data-action="borrar-calendario">Quitar excepción</button>
    </div>
    <p class="hint">Por defecto economato trabaja de lunes a viernes. Los departamentos pueden pedir la noche anterior a un día de servicio. Marca aquí los festivos, puentes o días especiales; la nota se verá en la línea de tiempo.</p>
    ${
      exceptions.length
        ? `<div class="cal-notes">${exceptions
            .map(
              (day) => `<p><strong>${ui.fmtDate(day.date)}</strong> ${day.exception.working ? 'Trabaja' : 'No trabaja'}${day.note ? `: ${ui.esc(day.note)}` : ''}</p>`,
            )
            .join('')}</div>`
        : ''
    }
  </div>`;
}

async function guardarCalendario(target) {
  const date = document.getElementById('cal-date')?.value;
  const working = document.getElementById('cal-working')?.value === '1';
  const note = document.getElementById('cal-note')?.value || '';
  if (!date) return ui.toast('Selecciona una fecha.', 'error');
  target.disabled = true;
  try {
    await api.put('/api/admin/calendario', { date, working, note });
    state.adminCalDate = date;
    ui.toast('Calendario actualizado.');
    await loadAdmin('calendario');
  } catch (error) {
    target.disabled = false;
    ui.toast(error.message, 'error');
  }
}

async function borrarCalendario() {
  const date = document.getElementById('cal-date')?.value || state.adminCalDate;
  if (!date) return;
  try {
    await api.del(`/api/admin/calendario/${encodeURIComponent(date)}`);
    ui.toast('Excepción eliminada.');
    await loadAdmin('calendario');
  } catch (error) {
    ui.toast(error.message, 'error');
  }
}

function cambiarMesAdmin(delta) {
  const [year, month] = (state.adminCalMonth || state.today.slice(0, 7)).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1 + delta, 1));
  const next = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  state.adminCalMonth = next;
  state.adminCalDate = `${next}-01`;
  renderAdmin();
}

function renderAdminUsuarios() {
  const { users } = state.adminUsers;
  const rows = users
    .map(
      (user) => `<tr>
        <td><strong>${ui.esc(user.username)}</strong></td>
        <td>${ui.esc(user.name)}</td>
        <td>${user.role === 'admin' ? '<span class="badge gold">Economato</span>' : '<span class="badge">Departamento</span>'}</td>
        <td>${ui.esc(user.departmentName || '—')}</td>
        <td>
          <div class="actions">
            <button type="button" class="icon-btn" data-action="editar-usuario" data-id="${ui.esc(user.id)}" title="Editar">${ui.icon('edit')}</button>
            <button type="button" class="icon-btn danger" data-action="borrar-usuario" data-id="${ui.esc(user.id)}" title="Eliminar">${ui.icon('trash')}</button>
          </div>
        </td>
      </tr>`,
    )
    .join('');

  return `<div class="admin-toolbar">
      <div class="spacer"></div>
      <button type="button" class="btn" data-action="nuevo-usuario">${ui.icon('plus')} Nuevo usuario</button>
    </div>
    <div class="panel table-wrap">
      <table class="admin-table">
        <thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Departamento</th><th style="text-align:right">Acciones</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

/* ------------------------------------------------------------ modales admin */

function abrirModalArticulo(article) {
  const categories = state.adminData.categories;
  const body = `
    <div class="field">
      <label for="art-name">Nombre del artículo</label>
      <input id="art-name" name="name" required maxlength="120" value="${ui.esc(article?.name || '')}" placeholder="Ej.: AGUA SIN GAS 0,5 L">
    </div>
    <div class="field-row">
      <div class="field">
        <label for="art-cat">Categoría</label>
        <select id="art-cat" name="categoryId">
          <option value="">Sin categoría</option>
          ${categories
            .map(
              (c) =>
                `<option value="${ui.esc(c.id)}" ${article?.categoryId === c.id ? 'selected' : ''}>${ui.esc(c.name)}</option>`,
            )
            .join('')}
        </select>
      </div>
      <div class="field">
        <label for="art-stock">Stock teórico</label>
        <input id="art-stock" name="stockText" maxlength="60" value="${ui.esc(article?.stockText || '')}" placeholder="Ej.: 2 cajas">
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="art-units">Unidades por caja</label>
        <input id="art-units" name="unidadesPorCaja" type="number" min="1" max="9999" inputmode="numeric" value="${article?.unidadesPorCaja || ''}" placeholder="Ej.: 6">
      </div>
      <div class="field">
        <label for="art-pack">Unidades por paquete</label>
        <select id="art-pack" name="unidadesPorPaquete">
          <option value="" ${!article?.unidadesPorPaquete ? 'selected' : ''}>Sin paquetes</option>
          <option value="25" ${article?.unidadesPorPaquete === 25 ? 'selected' : ''}>25 unidades</option>
          <option value="50" ${article?.unidadesPorPaquete === 50 ? 'selected' : ''}>50 unidades</option>
          <option value="100" ${article?.unidadesPorPaquete === 100 ? 'selected' : ''}>100 unidades</option>
        </select>
      </div>
    </div>
    <div class="field">
      <label for="art-mode">Se pide por</label>
      <select id="art-mode" name="modoPedido">
        <option value="ambos" ${(article?.modoPedido || 'ambos') === 'ambos' ? 'selected' : ''}>Cajas, paquetes y unidades</option>
        <option value="cajas" ${article?.modoPedido === 'cajas' ? 'selected' : ''}>Solo cajas</option>
        <option value="paquetes" ${article?.modoPedido === 'paquetes' ? 'selected' : ''}>Solo paquetes</option>
        <option value="unidades" ${article?.modoPedido === 'unidades' ? 'selected' : ''}>Solo unidades</option>
      </select>
    </div>
    <p class="hint">El stock teórico es orientativo. «Unidades por caja» y «unidades por paquete» permiten calcular el total: por ejemplo, 6 botellas por caja de vino, 24 refrescos o un paquete de 25/50/100 unidades. Si el artículo se pide suelto (un pincel, unas tijeras…), elige «Solo unidades».</p>`;

  ui.openModal({
    title: article ? 'Editar artículo' : 'Nuevo artículo',
    subtitle: state.adminData.department.name,
    body,
    confirmText: article ? 'Guardar cambios' : 'Crear artículo',
    onSubmit: async (formData) => {
      const name = String(formData.get('name') || '').trim();
      if (!name) throw new Error('Escribe un nombre para el artículo.');
      const payload = {
        name,
        categoryId: formData.get('categoryId') || null,
        stockText: String(formData.get('stockText') || '').trim(),
        unidadesPorCaja: formData.get('unidadesPorCaja') || null,
        unidadesPorPaquete: formData.get('unidadesPorPaquete') || null,
        modoPedido: formData.get('modoPedido') || 'ambos',
      };
      if (article) {
        await api.put(`/api/admin/articulos/${article.id}`, payload);
        ui.toast('Artículo actualizado.');
      } else {
        await api.post('/api/admin/articulos', { ...payload, departmentId: state.adminDept });
        ui.toast('Artículo creado.');
      }
      await loadAdmin('articulos');
    },
  });
}

function abrirModalCategoria(category) {
  const body = `
    <div class="field">
      <label for="cat-name">Nombre de la categoría</label>
      <input id="cat-name" name="name" required maxlength="60" value="${ui.esc(category?.name || '')}" placeholder="Ej.: VINOS">
    </div>
    <div class="field">
      <label for="cat-color">Color de la categoría</label>
      <input id="cat-color" name="color" type="color" value="${ui.esc(category?.color || '#2f6b4f')}">
    </div>
    <p class="hint">El color se usa para diferenciar los bloques en el pedido: por ejemplo, tintos, blancos y rosados. Los artículos sin categoría aparecen bajo «General».</p>`;

  ui.openModal({
    title: category ? 'Editar categoría' : 'Nueva categoría',
    subtitle: state.adminData.department.name,
    body,
    confirmText: category ? 'Guardar cambios' : 'Crear categoría',
    onSubmit: async (formData) => {
      const name = String(formData.get('name') || '').trim();
      if (!name) throw new Error('Escribe un nombre para la categoría.');
      const color = String(formData.get('color') || '#2f6b4f');
      if (category) {
        await api.put(`/api/admin/categorias/${category.id}`, { name, color });
        ui.toast('Categoría actualizada.');
      } else {
        await api.post('/api/admin/categorias', { name, color, departmentId: state.adminDept });
        ui.toast('Categoría creada.');
      }
      await loadAdmin('categorias');
    },
  });
}

function abrirModalUsuario(user) {
  const isNew = !user;
  const departments = state.adminUsers.departments;
  const role = user?.role || 'department';
  const departmentId = user?.departmentId || state.adminDept;

  const body = `
    <div class="field-row">
      <div class="field">
        <label for="user-username">Usuario</label>
        <input id="user-username" name="username" required maxlength="30" value="${ui.esc(user?.username || '')}" autocomplete="off" placeholder="Ej.: cafeteria">
      </div>
      <div class="field">
        <label for="user-name">Nombre visible</label>
        <input id="user-name" name="name" maxlength="80" value="${ui.esc(user?.name || '')}" placeholder="Ej.: Cafetería">
      </div>
    </div>
    <div class="field-row">
      <div class="field">
        <label for="user-role">Rol</label>
        <select id="user-role" name="role">
          <option value="department" ${role === 'department' ? 'selected' : ''}>Departamento</option>
          <option value="admin" ${role === 'admin' ? 'selected' : ''}>Economato</option>
        </select>
      </div>
      <div class="field" id="user-dept-field">
        <label for="user-dept">Departamento</label>
        <select id="user-dept" name="departmentId">
          ${departments
            .map(
              (d) =>
                `<option value="${ui.esc(d.id)}" ${departmentId === d.id ? 'selected' : ''}>${ui.esc(d.name)}</option>`,
            )
            .join('')}
        </select>
      </div>
    </div>
    <div class="field">
      <label for="user-password">Contraseña</label>
      <input id="user-password" name="password" type="password" minlength="6" ${isNew ? 'required' : ''} autocomplete="new-password" placeholder="${isNew ? 'Mínimo 6 caracteres' : 'Dejar en blanco para no cambiarla'}">
    </div>
    <p class="hint">Cada departamento entra con su usuario y solo ve su propio pedido. El usuario de economato ve todos los pedidos, el resumen y este catálogo.</p>`;

  ui.openModal({
    title: isNew ? 'Nuevo usuario' : 'Editar usuario',
    body,
    confirmText: isNew ? 'Crear usuario' : 'Guardar cambios',
    onMount: (modal) => {
      const roleSelect = modal.querySelector('#user-role');
      const deptField = modal.querySelector('#user-dept-field');
      const sync = () => deptField.classList.toggle('hidden', roleSelect.value !== 'department');
      roleSelect.addEventListener('change', sync);
      sync();
    },
    onSubmit: async (formData) => {
      const payload = {
        username: String(formData.get('username') || '').trim().toLowerCase(),
        name: String(formData.get('name') || '').trim(),
        role: formData.get('role') === 'admin' ? 'admin' : 'department',
        departmentId: formData.get('role') === 'department' ? formData.get('departmentId') : null,
      };
      const password = String(formData.get('password') || '');
      if (password) payload.password = password;

      if (!payload.username) throw new Error('Escribe un nombre de usuario.');
      if (isNew && password.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.');

      if (user) {
        await api.put(`/api/admin/usuarios/${user.id}`, payload);
        ui.toast('Usuario actualizado.');
        if (user.id === state.user.id) {
          state.user.name = payload.name || state.user.name;
          const nameEl = document.querySelector('.user-meta strong');
          if (nameEl) nameEl.textContent = state.user.name;
        }
      } else {
        await api.post('/api/admin/usuarios', payload);
        ui.toast('Usuario creado.');
      }
      await loadAdmin('usuarios');
    },
  });
}

/* ======================================================================
   EVENTOS
   ====================================================================== */

function onViewClick(event) {
  const target = event.target.closest('[data-action]');
  if (!target) return;

  const action = target.dataset.action;
  if (action === 'reload') {
    window.location.reload();
    return;
  }
  if (target.tagName === 'A') return;

  if (state.view === 'pedido') {
    if (action === 'prev-day') return cambiarFecha(desplazarDia(state.date, -1));
    if (action === 'next-day') return cambiarFecha(desplazarDia(state.date, 1));
    if (action === 'abrir-fecha') return cambiarFecha(target.dataset.date);
    if (action === 'guardar') return guardarPedido();
    if (action === 'vaciar') return vaciarPedido();
    if (action === 'eliminar-pedido') return eliminarPedido();
    if (action === 'nuevo-manual') return abrirModalManual();
    if (action === 'nota-articulo') return abrirModalNota(target.dataset.id);
    if (action === 'quitar-manual') return quitarManual(target.dataset.id);
    if (action === 'step') {
      const { id, field, dir } = target.dataset;
      const current = state.items.get(id)?.[field] || 0;
      const next = Math.max(0, Math.min(9999, current + Number(dir)));
      setCantidad(id, field, next);
      const input = viewEl.querySelector(
        `[data-qty][data-id="${id}"][data-field="${field}"]`,
      );
      if (input) input.value = next || '';
      updatePedidoTotals();
      updateSaveState();
      return;
    }
  }

  if (state.view === 'dia') {
    if (action === 'prev-day') return cambiarFecha(desplazarDia(state.date, -1));
    if (action === 'next-day') return cambiarFecha(desplazarDia(state.date, 1));
    if (action === 'abrir-dia') return cambiarFecha(target.dataset.date);
  }

  if (state.view === 'resumen' && action === 'csv') {
    return descargarCsv();
  }

  if (state.view === 'resumen' && action === 'abrir-pedido') {
    state.date = target.dataset.date;
    window.location.hash = state.user.role === 'admin' ? '#/dia' : '#/pedido';
    return;
  }

  if (state.view === 'admin') {
    if (action === 'nuevo-articulo') return abrirModalArticulo(null);
    if (action === 'unificar-grupo') return unificarGrupo(target);
    if (action === 'mantener-variantes') return mantenerVariantes(target);
    if (action === 'restaurar-variantes') return restaurarVariantes(target);
    if (action === 'cal-seleccionar') {
      state.adminCalDate = target.dataset.date;
      state.adminCalMonth = target.dataset.date.slice(0, 7);
      renderAdmin();
      return;
    }
    if (action === 'cal-mes-prev') return cambiarMesAdmin(-1);
    if (action === 'cal-mes-next') return cambiarMesAdmin(1);
    if (action === 'guardar-calendario') return guardarCalendario(target);
    if (action === 'borrar-calendario') return borrarCalendario();
    if (action === 'editar-articulo') {
      const article = state.adminData.articles.find((a) => a.id === target.dataset.id);
      if (article) abrirModalArticulo(article);
      return;
    }
    if (action === 'toggle-articulo') return alternarArticulo(target.dataset.id);
    if (action === 'borrar-articulo') return borrarArticulo(target.dataset.id);
    if (action === 'nueva-categoria') return abrirModalCategoria(null);
    if (action === 'editar-categoria') {
      const category = state.adminData.categories.find((c) => c.id === target.dataset.id);
      if (category) abrirModalCategoria(category);
      return;
    }
    if (action === 'borrar-categoria') return borrarCategoria(target.dataset.id);
    if (action === 'nuevo-usuario') return abrirModalUsuario(null);
    if (action === 'editar-usuario') {
      const user = state.adminUsers.users.find((u) => u.id === target.dataset.id);
      if (user) abrirModalUsuario(user);
      return;
    }
    if (action === 'borrar-usuario') return borrarUsuario(target.dataset.id);
  }
}

function onViewInput(event) {
  const target = event.target;

  if (target.matches('[data-qty]')) {
    const { id, field } = target.dataset;
    let value = Number.parseInt(target.value, 10);
    if (!Number.isFinite(value) || value < 0) value = 0;
    if (value > 9999) value = 9999;
    setCantidad(id, field, value);
    if (String(value) !== target.value) target.value = value ? String(value) : '';
    updatePedidoTotals();
    updateSaveState();
    return;
  }

  if (target.id === 'realizado-por') {
    state.requestedBy = target.value;
    state.dirty = true;
    guardarNombre(target.value);
    updateSaveState();
    return;
  }

  if (target.matches('[data-order-notes]')) {
    state.orderNotes = target.value.slice(0, 500);
    state.dirty = true;
    updateSaveState();
    return;
  }

  if (target.id === 'cal-date' && state.view === 'admin') {
    state.adminCalDate = target.value;
    state.adminCalMonth = target.value.slice(0, 7);
    renderAdmin();
    return;
  }

  if (target.id === 'buscar') {
    state.search = target.value;
    applySearch();
    return;
  }

  if (target.id === 'admin-buscar') {
    state.adminSearch = target.value;
    aplicarBusquedaAdmin();
  }
}

function onViewChange(event) {
  const target = event.target;

  if (target.id === 'fecha') {
    if (state.view === 'pedido' || state.view === 'dia') cambiarFecha(target.value);
    return;
  }

  if (target.id === 'dia-dept') {
    state.diaDept = target.value;
    loadDia();
    return;
  }

  if (target.id === 'resumen-mes') {
    if (!target.value) {
      target.value = state.mes;
      return;
    }
    state.mes = target.value;
    loadResumen();
    return;
  }

  if (target.id === 'resumen-dept') {
    state.resumenDept = target.value;
    loadResumen();
    return;
  }

  if (target.id === 'admin-dept') {
    state.adminDept = target.value;
    state.adminSearch = '';
    loadAdmin(state.adminTab);
  }
}

function aplicarBusquedaAdmin() {
  const term = state.adminSearch.trim().toLowerCase();
  viewEl.querySelectorAll('table.admin-table tbody tr[data-search]').forEach((row) => {
    row.classList.toggle('hidden', Boolean(term) && !row.dataset.search.includes(term));
  });
}

async function alternarArticulo(id) {
  const article = state.adminData.articles.find((a) => a.id === id);
  if (!article) return;
  try {
    await api.put(`/api/admin/articulos/${id}`, { active: !article.active });
    ui.toast(article.active ? 'Artículo oculto.' : 'Artículo visible de nuevo.');
    await loadAdmin('articulos');
  } catch (error) {
    ui.toast(error.message, 'error');
  }
}

async function borrarArticulo(id) {
  const article = state.adminData.articles.find((a) => a.id === id);
  if (!article) return;
  const ok = await ui.confirmDialog({
    title: 'Eliminar artículo',
    message: `¿Seguro que quieres eliminar <strong>${ui.esc(article.name)}</strong>? Los pedidos ya guardados conservan su copia, pero dejará de aparecer en el catálogo.`,
    confirmText: 'Eliminar',
  });
  if (!ok) return;
  try {
    await api.del(`/api/admin/articulos/${id}`);
    ui.toast('Artículo eliminado.');
    await loadAdmin('articulos');
  } catch (error) {
    ui.toast(error.message, 'error');
  }
}

async function borrarCategoria(id) {
  const category = state.adminData.categories.find((c) => c.id === id);
  if (!category) return;
  const ok = await ui.confirmDialog({
    title: 'Eliminar categoría',
    message: `¿Eliminar la categoría <strong>${ui.esc(category.name)}</strong>? Sus ${category.articles} artículos pasarán a «Sin categoría».`,
    confirmText: 'Eliminar',
  });
  if (!ok) return;
  try {
    await api.del(`/api/admin/categorias/${id}`);
    ui.toast('Categoría eliminada.');
    await loadAdmin('categorias');
  } catch (error) {
    ui.toast(error.message, 'error');
  }
}

async function borrarUsuario(id) {
  const user = state.adminUsers.users.find((u) => u.id === id);
  if (!user) return;
  const ok = await ui.confirmDialog({
    title: 'Eliminar usuario',
    message: `¿Seguro que quieres eliminar el usuario <strong>${ui.esc(user.username)}</strong>?`,
    confirmText: 'Eliminar',
  });
  if (!ok) return;
  try {
    await api.del(`/api/admin/usuarios/${id}`);
    ui.toast('Usuario eliminado.');
    await loadAdmin('usuarios');
  } catch (error) {
    ui.toast(error.message, 'error');
  }
}

