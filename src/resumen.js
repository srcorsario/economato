import { getState } from './db.js';
import { collator, HttpError, isValidMonth } from './util.js';
import { normalizarNombre } from './catalogo.js';

/**
 * Agrega los pedidos de un mes.
 * Devuelve los totales por departamento, el detalle por artículo y los pedidos originales.
 */
export function resumenMensual({ mes, departamento = 'todos', user }) {
  if (!isValidMonth(mes)) throw new HttpError(400, 'El mes no es válido.');
  const state = getState();

  let orders = state.orders.filter((o) => o.date.startsWith(mes));
  if (user.role !== 'admin') {
    orders = orders.filter((o) => o.departmentId === user.departmentId);
  } else if (departamento && departamento !== 'todos' && departamento !== 'all') {
    if (!state.departments.some((d) => d.id === departamento)) {
      throw new HttpError(404, 'Departamento no encontrado.');
    }
    orders = orders.filter((o) => o.departmentId === departamento);
  }

  const deptIndex = new Map(state.departments.map((d, i) => [d.id, i]));
  const deptName = new Map(state.departments.map((d) => [d.id, d.name]));
  const deptSuma = new Map(state.departments.map((d) => [d.id, Boolean(d.sumarRepetidos)]));
  const catIndex = new Map();
  for (const d of state.departments) {
    state.categories
      .filter((c) => c.departmentId === d.id)
      .sort((a, b) => a.order - b.order)
      .forEach((c, i) => catIndex.set(`${d.id}|${c.name}`, i));
  }

  const deptAgg = new Map();
  const artAgg = new Map();

  for (const order of orders) {
    const d = deptAgg.get(order.departmentId) || {
      id: order.departmentId,
      name: deptName.get(order.departmentId) ?? order.departmentId,
      sumarRepetidos: deptSuma.get(order.departmentId) || false,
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
        departmentName: d.name,
        name: item.name,
        category: item.category || null,
        stockText: item.stockText || null,
        cajas: 0,
        paquetes: 0,
        unidades: 0,
        pedidos: new Set(),
      };
      agg.cajas += item.cajas || 0;
      agg.paquetes += item.paquetes || 0;
      agg.unidades += item.unidades || 0;
      agg.pedidos.add(order.id);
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

  const totales = {
    pedidos: orders.length,
    lineas: departamentos.reduce((n, d) => n + d.lineas, 0),
    cajas: departamentos.reduce((n, d) => n + d.cajas, 0),
    paquetes: departamentos.reduce((n, d) => n + d.paquetes, 0),
    unidades: departamentos.reduce((n, d) => n + d.unidades, 0),
    articulos: articulos.length,
  };

  return { mes, departamentos, articulos, totales, pedidos: orders };
}
