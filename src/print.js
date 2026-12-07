import { getState } from './db.js';
import {
  esc,
  formatFecha,
  formatFechaLarga,
  formatHora,
  formatMesLargo,
  isValidDate,
  todayMadrid,
} from './util.js';
import { resumenMensual } from './resumen.js';
import { enriquecerPedido } from './catalogo.js';

function printStyles() {
  return `
    :root {
      --ink: #161b18;
      --muted: #66706a;
      --line: #c9c4b6;
      --soft: #f1efe8;
      --cat: #e7e3d7;
      --green: #173b2c;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; }
    body {
      font-family: "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: var(--ink);
      background: #eeece5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      font-size: 10pt;
    }
    .toolbar {
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; gap: 14px;
      padding: 10px 18px; background: #173b2c; color: #fff;
      box-shadow: 0 2px 8px rgba(0,0,0,.18);
    }
    .toolbar .ttitle { flex: 1; font-size: 13px; letter-spacing: .02em; opacity: .9; }
    .tbtn {
      font: inherit; font-size: 13px; cursor: pointer; text-decoration: none;
      border-radius: 8px; padding: 8px 16px; border: 1px solid rgba(255,255,255,.35);
      background: transparent; color: #fff; display: inline-flex; align-items: center; gap: 6px;
    }
    .tbtn.primary { background: #c8a45c; border-color: #c8a45c; color: #1b1b14; font-weight: 600; }
    .tbtn:hover { filter: brightness(1.08); }
    .hoja {
      width: 210mm; min-height: 297mm; margin: 18px auto; padding: 15mm 13mm 13mm;
      background: #fff; box-shadow: 0 10px 30px rgba(30,40,30,.14);
      position: relative; display: flex; flex-direction: column;
    }
    .doc-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 18px;
      border-bottom: 2.5px solid var(--green); padding-bottom: 8px; }
    .brand { display: flex; align-items: center; gap: 9px; }
    .brand-mark {
      width: 34px; height: 34px; border-radius: 50%; background: var(--green); color: #fff;
      display: grid; place-items: center; font-weight: 700; font-size: 16px; letter-spacing: .02em;
    }
    .brand-text { display: flex; flex-direction: column; line-height: 1.15; }
    .brand-text strong { font-size: 12.5pt; letter-spacing: .14em; color: var(--green); }
    .brand-text span { font-size: 7.5pt; color: var(--muted); letter-spacing: .08em; text-transform: uppercase; }
    .doc-title { flex: 1; text-align: center; }
    .doc-title h1 { margin: 0; font-size: 17pt; letter-spacing: .06em; font-weight: 700; }
    .doc-title .dept { margin: 2px 0 0; font-size: 11.5pt; font-weight: 600; color: var(--green); text-transform: uppercase; letter-spacing: .05em; }
    .doc-date { text-align: right; min-width: 34mm; }
    .doc-date span { display: block; font-size: 7.5pt; letter-spacing: .12em; color: var(--muted); }
    .doc-date strong { font-size: 12.5pt; }
    .meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; margin: 7px 0 10px; font-size: 8.5pt; color: var(--muted); }
    .meta span:empty { display: none; }
    .meta-person strong { color: var(--green); }
    .item-note { margin-top: 1px; font-size: 7.4pt; color: var(--muted); font-style: italic; }
    .order-notes-print { margin: 3mm 0 1mm; padding: 2mm 3mm; border-left: 2px solid var(--green); background: #f7f5ee; font-size: 8.5pt; color: var(--ink); }
    .order-notes-print strong { color: var(--green); }
    @media screen { .print-top-space { display: none; } }
    @media print { .print-top-space { height: 5mm; } }
    table.tabla { width: 100%; border-collapse: collapse; }
    table.tabla thead { display: table-header-group; }
    table.tabla th {
      background: var(--soft); border: 1px solid var(--line); padding: 5px 6px;
      font-size: 7.6pt; letter-spacing: .09em; text-transform: uppercase; color: #3d453f; text-align: left;
    }
    /* La cabecera va dentro de <thead> para que se repita en todas las páginas */
    table.tabla tr.doc-head-row > th {
      background: transparent; border: 0; padding: 0;
      text-transform: none; letter-spacing: normal; font-size: inherit; color: var(--ink);
    }
    table.tabla tr.doc-head-row { break-inside: avoid; }
    table.tabla tr.run-row > th {
      background: var(--green); color: #fff; border: 0; padding: 4px 6px;
      font-size: 7.6pt; letter-spacing: .12em; text-transform: uppercase;
    }
    table.tabla td { border: 1px solid var(--line); padding: 4.6px 6px; font-size: 9.4pt; vertical-align: middle; }
    table.tabla tr { break-inside: avoid; }
    .col-num { width: 13mm; text-align: center !important; }
    .col-paq { width: 12mm; text-align: center !important; }
    .col-total { width: 16mm; text-align: center !important; }
    .col-serv { width: 24mm; }
    td.num { text-align: center; font-variant-numeric: tabular-nums; }
    tr.cat td {
      background: var(--cat); font-weight: 700; font-size: 8.6pt; letter-spacing: .09em;
      text-transform: uppercase; padding: 5px 6px;
    }
    tr.cat { break-after: avoid; }
    tr.sub { break-after: avoid; }
    .doc-foot { margin-top: auto; padding-top: 7mm; display: flex; align-items: flex-end; justify-content: space-between; gap: 20px; }
    .totales { font-size: 9pt; color: #333a35; }
    .totales strong { color: var(--green); }
    .firma { font-size: 8.5pt; color: var(--muted); text-align: right; }
    .firma .linea { display: inline-block; width: 52mm; border-bottom: 1px solid #8a918a; margin-left: 5px; height: 12px; }
    .vacio { margin: 40mm auto; text-align: center; color: var(--muted); font-size: 11pt; }
    .cards { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin: 8mm 0 6mm; }
    .card { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; background: #fbfaf5; }
    .card span { display: block; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
    .card strong { font-size: 16pt; color: var(--green); font-variant-numeric: tabular-nums; }
    h2.sec { font-size: 10pt; text-transform: uppercase; letter-spacing: .1em; margin: 7mm 0 2.5mm; color: var(--green);
      border-bottom: 1px solid var(--line); padding-bottom: 2mm; }
    tr.grupo td { background: #f3f1e9; font-weight: 700; font-size: 8.6pt; text-transform: uppercase; letter-spacing: .07em; }
    tr.sub td { background: #faf9f4; font-weight: 600; font-size: 8.4pt; font-style: italic; }
    .dept-block { margin-top: 4mm; break-inside: auto; }
    .dept-block thead { break-after: avoid; }
    h2.sec { break-after: avoid; }
    .pie-nota { margin-top: 4mm; font-size: 8pt; color: var(--muted); }
    @media screen and (max-width: 900px) {
      .hoja { width: auto; min-height: 0; margin: 10px; padding: 18px 14px; }
      .doc-head { flex-wrap: wrap; }
      .doc-title { order: -1; flex-basis: 100%; text-align: left; margin-bottom: 4px; }
      .doc-date { text-align: right; }
      .cards { grid-template-columns: repeat(2, 1fr); }
    }
    @page { size: A4; margin: 6mm 11mm 6mm; }
    @media print {
      body { background: #fff; font-size: 9.5pt; }
      .no-print { display: none !important; }
      .hoja {
        width: 188mm;
        max-width: 100%;
        min-height: 0;
        margin: 0 auto;
        padding: 0;
        box-shadow: none;
        break-after: page;
        page-break-after: always;
      }
      .hoja:last-of-type { break-after: auto; page-break-after: auto; }
      table.tabla td { padding: 3.4px 5px; font-size: 9pt; }
      table.tabla th { padding: 4px 5px; }
      tr.cat td { padding: 4px 5px; }
      .doc-foot { padding-top: 5mm; }
    }
  `;
}

function layout(title, body, { scripts = true } = {}) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${printStyles()}</style>
</head>
<body>
${body}
${scripts ? '<script src="/js/print.js"></script>' : ''}
</body>
</html>`;
}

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

function hojaDepartamento(dept, order, fecha, primera) {
  const groups = chunkCategorias(order.items);
  const cajas = order.items.reduce((n, i) => n + (i.cajas || 0), 0);
  const paquetes = order.items.reduce((n, i) => n + (i.paquetes || 0), 0);
  const unidades = order.items.reduce((n, i) => n + (i.unidades || 0), 0);
  const hora = formatHora(order.updatedAt);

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
                <p class="dept">${esc(dept.name)}</p>
              </div>
              <div class="doc-date">
                <span>DÍA</span>
                <strong>${esc(formatFecha(fecha))}</strong>
              </div>
            </div>
            <div class="meta">
              <span>${primera ? esc(formatFechaLarga(fecha)) : ''}</span>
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

export function renderHoja({ user, fecha, departamento }) {
  const state = getState();
  const fechaValida = isValidDate(fecha) ? fecha : todayMadrid();

  let departments;
  if (user.role !== 'admin') {
    departments = state.departments.filter((d) => d.id === user.departmentId);
  } else if (departamento && departamento !== 'todos' && departamento !== 'all') {
    departments = state.departments.filter((d) => d.id === departamento);
  } else {
    departments = state.departments;
  }

  const conPedido = departments
    .map((dept) => {
      const order = state.orders.find((o) => o.date === fechaValida && o.departmentId === dept.id);
      return { dept, order: order ? enriquecerPedido(order, state) : null };
    })
    .filter((x) => x.order);

  const titulo = `Hoja de pedido · ${formatFecha(fechaValida)}`;
  const cuerpo = conPedido.length
    ? conPedido.map((x, i) => hojaDepartamento(x.dept, x.order, fechaValida, i === 0)).join('')
    : `<section class="hoja"><div class="vacio">
        <p>No hay pedidos guardados para el día <strong>${esc(formatFecha(fechaValida))}</strong>.</p>
      </div></section>`;

  return layout(titulo, `${toolbar(titulo, `/#/${user.role === 'admin' ? 'dia' : 'pedido'}`)}${cuerpo}`);
}

export function renderResumenHoja({ user, mes, departamento }) {
  const data = resumenMensual({ mes, departamento, user });
  const titulo = `Resumen ${formatMesLargo(mes)}`;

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
                <tr class="run-row"><th colspan="5">${esc(bloque.name)} · ${esc(formatMesLargo(mes))}</th></tr>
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

  const body = `<section class="hoja">
    <header class="doc-head">
      <div class="brand">
        <div class="brand-mark">E</div>
        <div class="brand-text"><strong>ECONOMATO</strong><span>Pedidos internos</span></div>
      </div>
      <div class="doc-title">
        <h1>RESUMEN MENSUAL</h1>
        <p class="dept">${esc(formatMesLargo(mes))}</p>
      </div>
      <div class="doc-date"><span>MES</span><strong>${esc(mes)}</strong></div>
    </header>
    ${cards}
    <h2 class="sec">Totales por departamento</h2>
    ${porDepartamento}
    ${detalle}
    <p class="pie-nota">Documento generado por la aplicación de pedidos de economato. Las cantidades se expresan en cajas y unidades.</p>
  </section>`;

  return layout(titulo, `${toolbar(titulo, `/#/resumen`)}${body}`);
}
