import { getMe, getOrders, getResumen, hasSession, todayMadrid } from './store.js';
import { esc, fmtDate, fmtDateLong, fmtMes, fmtTime } from './ui.js';

const root = document.getElementById('print-root');
const params = new URLSearchParams(window.location.search);
const tipo = params.get('tipo') === 'resumen' ? 'resumen' : 'dia';
const auto = params.get('auto') === '1';

function toolbar(title, backHref) {
  return `<div class="toolbar no-print">
    <a class="tbtn" href="${esc(backHref)}">← Volver</a>
    <div class="ttitle">${esc(title)}</div>
    <button class="tbtn primary" id="btn-imprimir" type="button">Imprimir</button>
  </div>`;
}

function chunkCategorias(items) {
  const groups = [];
  let current;
  for (const item of items) {
    if (!groups.length || item.category !== current) {
      groups.push({ category: item.category, color: item.categoryColor || null, items: [] });
      current = item.category;
    }
    groups[groups.length - 1].items.push(item);
  }
  return groups;
}

function hojaDepartamento(deptName, order, fecha, primera) {
  const groups = chunkCategorias(order.items);
  const cajas = order.items.reduce((n, i) => n + (i.cajas || 0), 0);
  const paquetes = order.items.reduce((n, i) => n + (i.paquetes || 0), 0);
  const unidades = order.items.reduce((n, i) => n + (i.unidades || 0), 0);
  const hora = fmtTime(order.updatedAt);

  const filas = groups
    .map((group) => {
      const cabecera = group.category
        ? `<tr class="cat"><td colspan="6"${group.color ? ` style="border-left:3px solid ${esc(group.color)}"` : ''}>${esc(group.category)}</td></tr>`
        : '';
      const items = group.items
        .map((item) => {
          const factorCaja = Number(item.unidadesPorCaja) || 0;
          const factorPaquete = Number(item.unidadesPorPaquete) || 0;
          const total =
            (item.cajas || 0) * factorCaja +
            (item.paquetes || 0) * factorPaquete +
            (item.unidades || 0);
          return `<tr>
            <td>${esc(item.name)}${item.note ? `<div class="item-note">${esc(item.note)}</div>` : ''}</td>
            <td class="num">${item.cajas || '—'}</td>
            <td class="num">${item.paquetes || '—'}</td>
            <td class="num">${item.unidades || '—'}</td>
            <td class="num">${total || '—'}</td>
            <td></td>
          </tr>`;
        })
        .join('');
      return cabecera + items;
    })
    .join('');

  return `<section class="hoja">
    <table class="tabla">
      <thead>
        <tr class="doc-head-row">
          <th colspan="6">
            <div class="print-top-space"></div>
            <div class="doc-head">
              <div class="brand">
                <div class="brand-mark">E</div>
                <div class="brand-text"><strong>ECONOMATO</strong><span>Pedidos internos</span></div>
              </div>
              <div class="doc-title">
                <h1>HOJA DE PEDIDO</h1>
                <p class="dept">${esc(deptName)}</p>
              </div>
              <div class="doc-date">
                <span>DÍA</span>
                <strong>${esc(fmtDate(fecha))}</strong>
              </div>
            </div>
            <div class="meta">
              <span>${primera ? esc(fmtDateLong(fecha)) : ''}</span>
              <span class="meta-person">Realizado por: <strong>${esc(order.requestedBy || 'Sin especificar')}</strong></span>
              <span>${hora ? `Guardado a las ${esc(hora)}` : ''} · ${order.items.length} artículos</span>
            </div>
          </th>
        </tr>
        <tr class="cols">
          <th>Producto</th>
          <th class="col-num">Cajas</th>
          <th class="col-paq">Paq.</th>
          <th class="col-num">Uds</th>
          <th class="col-total">Total uds</th>
          <th class="col-serv">Servido</th>
        </tr>
      </thead>
      <tbody>${filas}</tbody>
    </table>
    ${order.notes ? `<div class="order-notes-print"><strong>Notas para economato:</strong> ${esc(order.notes)}</div>` : ''}
    <footer class="doc-foot">
      <div class="totales">Total: <strong>${order.items.length}</strong> artículos · <strong>${cajas}</strong> cajas · <strong>${paquetes}</strong> paq. · <strong>${unidades}</strong> uds</div>
      <div class="firma">Revisado por economato <span class="linea"></span></div>
    </footer>
  </section>`;
}

function renderHoja(orders, fecha) {
  if (!orders.length) {
    return `<section class="hoja"><div class="vacio">
      <p>No hay pedidos guardados para el día <strong>${esc(fmtDate(fecha))}</strong>.</p>
    </div></section>`;
  }
  return orders
    .map((order, index) => hojaDepartamento(order.departmentName, order, fecha, index === 0))
    .join('');
}

function renderResumen(data, mes) {
  const cards = `<div class="cards">
    <div class="card"><span>Pedidos</span><strong>${data.totales.pedidos}</strong></div>
    <div class="card"><span>Artículos distintos</span><strong>${data.totales.articulos}</strong></div>
    <div class="card"><span>Cajas</span><strong>${data.totales.cajas}</strong></div>
    <div class="card"><span>Paquetes</span><strong>${data.totales.paquetes || 0}</strong></div>
    <div class="card"><span>Unidades</span><strong>${data.totales.unidades}</strong></div>
  </div>`;

  const porDepartamento = data.departamentos.length
    ? `<table class="tabla">
        <thead><tr><th>Departamento</th><th class="col-num">Pedidos</th><th class="col-num">Líneas</th><th class="col-num">Cajas</th><th class="col-paq">Paq.</th><th class="col-num">Uds</th></tr></thead>
        <tbody>${data.departamentos
          .map(
            (d) => `<tr>
              <td>${esc(d.name)}</td>
              <td class="num">${d.pedidos}</td>
              <td class="num">${d.lineas}</td>
              <td class="num">${d.cajas}</td>
              <td class="num">${d.paquetes || 0}</td>
              <td class="num">${d.unidades}</td>
            </tr>`,
          )
          .join('')}</tbody>
      </table>`
    : '<p class="pie-nota">No hay pedidos en este mes.</p>';

  let detalle = '';
  if (data.articulos.length) {
    const bloques = [];
    let actual = null;
    for (const a of data.articulos) {
      if (!actual || actual.id !== a.departmentId) {
        actual = { id: a.departmentId, name: a.departmentName, categorias: [] };
        bloques.push(actual);
      }
      let categoria = actual.categorias[actual.categorias.length - 1];
      if (!categoria || categoria.name !== a.category) {
        categoria = { name: a.category, items: [] };
        actual.categorias.push(categoria);
      }
      categoria.items.push(a);
    }

    const tablas = bloques
      .map(
        (bloque) => `<div class="dept-block">
          <table class="tabla">
            <thead>
              <tr class="run-row"><th colspan="5">${esc(bloque.name)} · ${esc(fmtMes(mes))}</th></tr>
              <tr><th>Producto</th><th class="col-num">Cajas</th><th class="col-paq">Paq.</th><th class="col-num">Uds</th><th class="col-num">Veces</th></tr>
            </thead>
            <tbody>
              ${bloque.categorias
                .map(
                  (categoria) =>
                    `<tr class="sub"><td colspan="5">${esc(categoria.name || 'General')}</td></tr>${categoria.items
                      .map(
                        (a) => `<tr>
                          <td>${esc(a.name)}</td>
                          <td class="num">${a.cajas || '—'}</td>
                          <td class="num">${a.paquetes || '—'}</td>
                          <td class="num">${a.unidades || '—'}</td>
                          <td class="num">${a.pedidos}</td>
                        </tr>`,
                      )
                      .join('')}`,
                )
                .join('')}
            </tbody>
          </table>
        </div>`,
      )
      .join('');

    detalle = `<h2 class="sec">Detalle de artículos pedidos</h2>${tablas}`;
  }

  return `<section class="hoja">
    <header class="doc-head">
      <div class="brand">
        <div class="brand-mark">E</div>
        <div class="brand-text"><strong>ECONOMATO</strong><span>Pedidos internos</span></div>
      </div>
      <div class="doc-title">
        <h1>RESUMEN MENSUAL</h1>
        <p class="dept">${esc(fmtMes(mes))}</p>
      </div>
      <div class="doc-date"><span>MES</span><strong>${esc(mes)}</strong></div>
    </header>
    ${cards}
    <h2 class="sec">Totales por departamento</h2>
    ${porDepartamento}
    ${detalle}
    <p class="pie-nota">Documento generado por la aplicación de pedidos de economato. Las cantidades se expresan en cajas y unidades.</p>
  </section>`;
}

function finish(title, backHref, body) {
  document.title = title;
  root.innerHTML = toolbar(title, backHref) + body;
  document.getElementById('btn-imprimir')?.addEventListener('click', () => window.print());
  if (auto) setTimeout(() => window.print(), 250);
}

async function init() {
  try {
    if (!(await hasSession())) {
      window.location.replace('login.html');
      return;
    }

    const me = await getMe();
    const fecha = params.get('fecha') || todayMadrid();
    const mes = params.get('mes') || todayMadrid().slice(0, 7);
    const departamento = params.get('departamento') || 'todos';
    const back =
      tipo === 'resumen'
        ? 'index.html#/resumen'
        : me.user.role === 'admin'
          ? 'index.html#/dia'
          : 'index.html#/pedido';

    if (tipo === 'resumen') {
      const data = await getResumen(mes, departamento);
      finish(`Resumen ${fmtMes(mes)}`, back, renderResumen(data, mes));
    } else {
      const data = await getOrders(fecha, departamento);
      finish(`Hoja de pedido · ${fmtDate(fecha)}`, back, renderHoja(data.orders, fecha));
    }
  } catch (error) {
    if (error.status === 401) {
      window.location.replace('login.html');
      return;
    }
    finish('No se pudo imprimir', 'index.html', `<section class="hoja"><div class="vacio">
      <p>${esc(error.message)}</p>
    </div></section>`);
  }
}

init();
