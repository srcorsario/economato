/**
 * Migraciones y valores por defecto del catálogo.
 *
 * - Añade color a las categorías.
 * - Separa los vinos de Roland Garros y Wimbledon en tintos, blancos, rosados y burbujas.
 * - Añade el formato de caja y el modo de pedido a los artículos.
 *
 * Es idempotente: se puede ejecutar en cada arranque sin duplicar nada.
 */

import { normalizarCalendario } from './calendario.js';

const WINE_GROUPS = [
  { key: 'tintos', name: 'VINOS TINTOS', color: '#7a2f35' },
  { key: 'blancos', name: 'VINOS BLANCOS', color: '#b08d3f' },
  { key: 'rosados', name: 'VINOS ROSADOS', color: '#c97f8d' },
  { key: 'burbujas', name: 'CAVAS Y CHAMPAGNES', color: '#8a6d3b' },
];

const PALETTE = [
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

// Correcciones de nombres muy claras. Las dudas se resuelven desde la pestaña
// temporal «Unificar nombres» del catálogo.
const ALIASES = new Map([
  ['STELA ARTOIS', 'STELLA ARTOIS'],
  ['STELLA ARTON', 'STELLA ARTOIS'],
  ['STELLA ARTONS', 'STELLA ARTOIS'],
  ['LECHE DE ALMENDRAS', 'LECHE DE ALMENDRA'],
  ['TONICA SWEEPES', 'TONICA SCHWEPPES'],
  ['VASOS CARTON 0,50', 'VASOS CARTON 0,5'],
  ['GARRAFA AGUA DE PERSONAL', 'GARRAFA AGUA PERSONAL'],
  ['VINO TINTO- EL COLUMPIO', 'VINO TINTO EL COLUMPIO'],
  ['VINO TINTO COLUMPIO', 'VINO TINTO EL COLUMPIO'],
  ['PROJECTE TERRA BLANCO', 'VINO PROJECTE TERRA BLANCO'],
  ['ANNA DE CODORNIU', 'CAVA ANNA DE CODORNIU'],
  ['FANTA LIMON PET', 'FANTA LIMON PET 1L'],
  ['AGUA SAN PELLEGRINO 0,5', 'AGUA SAN PELLEGRINO 50CL'],
  ['COCA COLA 35CL', 'COCA COLA BOTELLA 35CL'],
  ['COCA COLA', 'COCA COLA BOTELLA 35CL'],
  ['COCA COLA ZERO', 'COCA COLA ZERO BOTELLA 35CL'],
  ['COCA COLA ZERO 35CL', 'COCA COLA ZERO BOTELLA 35CL'],
  ['FANTA NARANJA', 'FANTA NARANJA 23CL'],
  ['FANTA NARANJA BOTELLA', 'FANTA NARANJA 23CL'],
  ['FANTA NARANJA PLASTICO', 'FANTA NARANJA PET 1L'],
  ['FANTA LIMON', 'FANTA LIMON 23CL'],
  ['FANTA LIMON BOTELLA', 'FANTA LIMON 23CL'],
  ['FANTA LIMON PLASTICO', 'FANTA LIMON PET 1L'],
  ['SPRITE', 'SPRITE 23CL'],
  ['SPRITE BOTELLA', 'SPRITE 23CL'],
  ['TONICA NORDIC', 'TONICA NORDIC 23CL'],
  ['SAN MIGUEL', 'SAN MIGUEL BOTELLA 33CL'],
  ['SAN MIGUEL BOTELLA', 'SAN MIGUEL BOTELLA 33CL'],
  ['SAN MIGUEL SIN GLUTEN', 'SAN MIGUEL SIN GLUTEN BOTELLA'],
  ['SAN MIGUEL RATLER', 'SAN MIGUEL RATLER BOTELLA'],
  ['AGUA SIN GAS 0,5 CRISTAL', 'AGUA SIN GAS CRISTAL 0,5L.'],
  ['AGUA SIN GAS', 'AGUA SIN GAS CRISTAL 0,5L.'],
  ['AGUA CON GAS 0,5 CRISTAL', 'AGUA CON GAS CRISTAL 0,5L.'],
  ['AGUA CON GAS', 'AGUA CON GAS CRISTAL 0,5L.'],
  ['AQUARIUS NARANJA', 'AQUARIUS NARANJA 30CL'],
  ['AQUARIUS LIMON', 'AQUARIUS LIMON 30CL'],
]);

function normalized(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

export function normalizarNombre(name) {
  return normalized(name).replace(/\s+/g, ' ').trim();
}

/**
 * Suma las líneas que son el mismo producto (mismo nombre) y conserva la primera
 * como referencia de categoría, stock y formato.
 */
export function agruparPorNombre(items) {
  const groups = new Map();
  for (const item of items) {
    const key = normalizarNombre(item.name);
    const current = groups.get(key);
    if (!current) {
      groups.set(key, { ...item });
      continue;
    }
    current.cajas = (current.cajas || 0) + (item.cajas || 0);
    current.paquetes = (current.paquetes || 0) + (item.paquetes || 0);
    current.unidades = (current.unidades || 0) + (item.unidades || 0);
  }
  return [...groups.values()];
}

function tipoVino(name) {
  const n = normalized(name);
  if (/CAVA|CHAMPAGNE|CHAMPAN|PROSECCO|ESPUMOSO|CODORNIU|ROGER DE FLOR|LAURENT PERRIER|LOUIS ROEDERER/.test(n)) {
    return 'burbujas';
  }
  if (/ROSAD|ROSE|LLAGRIMA/.test(n)) return 'rosados';
  if (
    /BLANC|BLANCO|CHARDON|SAUVIGNON|VERDEJO|ALBARI|RIESLING|GODELLO|XARELO|MACABEO|PARELLADA|CHABLIS|LOESS|OREMUS|QUIBIA|LLAMPUGA|MAR DE FRADES|PIRINEOS|ATTIS|VIVER|ES PERIC|PROJECTE|BANCO/.test(
      n,
    )
  ) {
    return 'blancos';
  }
  return 'tintos';
}

function separarVinos(catalog, departmentId, categoryName) {
  const category = catalog.categories.find((c) => c.departmentId === departmentId && c.name === categoryName);
  if (!category) return false;

  const articles = catalog.articles.filter((a) => a.categoryId === category.id);
  if (!articles.length) return false;

  const groups = { tintos: [], blancos: [], rosados: [], burbujas: [] };
  for (const article of articles) groups[tipoVino(article.name)].push(article);

  const departmentCategories = catalog.categories
    .filter((c) => c.departmentId === departmentId)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const categoryIndex = departmentCategories.findIndex((c) => c.id === category.id);

  const created = [];
  for (const group of WINE_GROUPS) {
    if (!groups[group.key].length) continue;
    let target = catalog.categories.find((c) => c.departmentId === departmentId && c.name === group.name);
    if (!target) {
      target = {
        id: `cat-${departmentId}-vino-${group.key}`,
        departmentId,
        name: group.name,
        order: 0,
        color: group.color,
      };
      catalog.categories.push(target);
    }
    if (!target.color) target.color = group.color;
    for (const article of groups[group.key]) article.categoryId = target.id;
    created.push(target);
  }

  catalog.categories = catalog.categories.filter((c) => c.id !== category.id);

  const createdIds = new Set(created.map((c) => c.id));
  const remaining = catalog.categories
    .filter((c) => c.departmentId === departmentId && !createdIds.has(c.id))
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  const ordered = [
    ...remaining.slice(0, categoryIndex < 0 ? remaining.length : categoryIndex),
    ...created,
    ...remaining.slice(categoryIndex < 0 ? remaining.length : categoryIndex),
  ];
  ordered.forEach((c, index) => {
    c.order = index + 1;
  });

  return true;
}

function formatoPorDefecto(article, categories) {
  const category = categories.find((c) => c.id === article.categoryId);
  const categoryName = normalized(category?.name);
  const articleName = normalized(article.name);

  if (/VINOS|VINOTECA|CAVAS|CHAMPAGNES/.test(categoryName)) return 6;
  if (/REFRESCOS|CERVEZAS/.test(categoryName)) return 24;
  if (/PAPEL SECAMANOS/.test(articleName)) return 6;
  return null;
}

function tieneFormato(article) {
  return (
    article.unidadesPorCaja != null ||
    article.unidadesPorPaquete != null ||
    (article.modoPedido && article.modoPedido !== 'ambos')
  );
}

/**
 * Copia a todos los departamentos los formatos preparados en Roland Garros.
 * Si hay artículos repetidos en Roland Garros, toma el que tenga formato definido.
 */
export function sincronizarFormatos(catalog) {
  const sourceArticles = new Map();
  for (const article of catalog.articles) {
    if (!tieneFormato(article)) continue;
    const key = normalizarNombre(article.name);
    const current = sourceArticles.get(key);
    const score =
      (article.unidadesPorCaja != null ? 4 : 0) +
      (article.unidadesPorPaquete != null ? 2 : 0) +
      (article.modoPedido && article.modoPedido !== 'ambos' ? 1 : 0) +
      (article.departmentId === 'roland-garros' ? 10 : 0);
    if (!current || score > current.score) sourceArticles.set(key, { article, score });
  }

  let changed = false;
  for (const article of catalog.articles) {
    const source = sourceArticles.get(normalizarNombre(article.name))?.article;
    if (!source || source.id === article.id) continue;

    if (article.unidadesPorCaja !== source.unidadesPorCaja) {
      article.unidadesPorCaja = source.unidadesPorCaja ?? null;
      changed = true;
    }
    if (article.unidadesPorPaquete !== source.unidadesPorPaquete) {
      article.unidadesPorPaquete = source.unidadesPorPaquete ?? null;
      changed = true;
    }
    if (article.modoPedido !== source.modoPedido) {
      article.modoPedido = source.modoPedido || 'ambos';
      changed = true;
    }
  }
  return changed;
}

function aplicarAliases(catalog) {
  let changed = false;
  for (const article of catalog.articles) {
    const alias = ALIASES.get(normalizarNombre(article.name));
    if (alias && article.name !== alias) {
      article.name = alias;
      changed = true;
    }
  }
  return changed;
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function ratioNombre(a, b) {
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length, 1);
}

function tokensNombre(name) {
  return normalizarNombre(name).split(' ').filter(Boolean);
}

function jaccard(a, b) {
  const sa = new Set(a);
  const sb = new Set(b);
  let intersection = 0;
  for (const token of sa) if (sb.has(token)) intersection += 1;
  return intersection / (sa.size + sb.size - intersection || 1);
}

const ATRIBUTOS_DISTINTOS = new Set([
  'ZERO',
  'SIN',
  'CON',
  'TINTO',
  'BLANCO',
  'ROSADO',
  'NARANJA',
  'LIMON',
  'MANZANA',
  'PINA',
  'TOMATE',
  'MENTA',
  'POLEO',
  'CAFE',
  'TE',
  'VERDE',
  'NEGRO',
  'ROJO',
]);

function difierenAtributos(a, b) {
  const sa = new Set(a);
  const sb = new Set(b);
  for (const token of new Set([...sa, ...sb])) {
    if (!ATRIBUTOS_DISTINTOS.has(token)) continue;
    if (sa.has(token) !== sb.has(token)) return true;
  }
  return false;
}

/**
 * Propone grupos de artículos con nombres parecidos para revisarlos a mano.
 */
export function gruposNombresSimilares(catalog) {
  const departments = new Map(catalog.departments.map((d) => [d.id, d.name]));
  const categories = new Map(catalog.categories.map((c) => [c.id, c.name]));
  const articles = catalog.articles.map((article) => ({
    id: article.id,
    name: article.name,
    departmentId: article.departmentId,
    departmentName: departments.get(article.departmentId) ?? article.departmentId,
    categoryName: article.categoryId ? categories.get(article.categoryId) ?? null : null,
    stockText: article.stockText || null,
    unidadesPorCaja: article.unidadesPorCaja ?? null,
    unidadesPorPaquete: article.unidadesPorPaquete ?? null,
    modoPedido: article.modoPedido || 'ambos',
  }));
  const byName = new Map();
  for (const article of articles) {
    const key = normalizarNombre(article.name);
    if (!byName.has(key)) byName.set(key, { key, name: article.name, articles: [] });
    byName.get(key).articles.push(article);
  }

  const names = [...byName.values()];
  const parent = new Map(articles.map((a) => [a.id, a.id]));
  const find = (id) => {
    let current = id;
    while (parent.get(current) !== current) {
      parent.set(current, parent.get(parent.get(current)));
      current = parent.get(current);
    }
    return current;
  };
  const union = (a, b) => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent.set(rootB, rootA);
  };

  for (let i = 0; i < names.length; i += 1) {
    const a = names[i];
    const ta = tokensNombre(a.name);
    for (let j = i + 1; j < names.length; j += 1) {
      const b = names[j];
      if (a.key === b.key) continue;
      const tb = tokensNombre(b.name);
      if (difierenAtributos(ta, tb)) continue;
      const common = jaccard(ta, tb);
      const ratio = ratioNombre(a.key, b.key);
      const contains = a.key.includes(b.key) || b.key.includes(a.key);
      if (
        !(
          (ratio >= 0.83 && common >= 0.55) ||
          (ratio >= 0.9 && common >= 0.45) ||
          (contains && ratio >= 0.72 && common >= 0.5)
        )
      ) {
        continue;
      }
      union(a.articles[0].id, b.articles[0].id);
    }
  }

  const groupsById = new Map();
  for (const article of articles) {
    const root = find(article.id);
    if (!groupsById.has(root)) groupsById.set(root, []);
    groupsById.get(root).push(article);
  }

  const groups = [];
  const variantes = new Set(catalog.nombresVariantes || []);
  for (const groupArticles of groupsById.values()) {
    const distinctNames = new Set(groupArticles.map((a) => normalizarNombre(a.name)));
    if (distinctNames.size < 2 || groupArticles.length > 12) continue;

    const signature = [...distinctNames].sort().join(' | ');
    if (variantes.has(signature)) continue;

    const counts = new Map();
    for (const article of groupArticles) {
      const key = normalizarNombre(article.name);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    let suggestedName = groupArticles[0].name;
    let bestCount = 0;
    for (const article of groupArticles) {
      const count = counts.get(normalizarNombre(article.name));
      if (count > bestCount || (count === bestCount && article.name.length > suggestedName.length)) {
        bestCount = count;
        suggestedName = article.name;
      }
    }
    const alias = groupArticles
      .map((a) => ALIASES.get(normalizarNombre(a.name)))
      .find(Boolean);
    if (alias) suggestedName = alias;

    groups.push({
      signature,
      suggestedName,
      articles: groupArticles.sort(
        (a, b) =>
          a.departmentName.localeCompare(b.departmentName, 'es') ||
          (a.categoryName || '').localeCompare(b.categoryName || '', 'es') ||
          a.name.localeCompare(b.name, 'es'),
      ),
    });
  }

  groups.sort((a, b) => b.articles.length - a.articles.length || a.suggestedName.localeCompare(b.suggestedName, 'es'));
  return {
    groups: groups.slice(0, 40),
    articles,
    departments: catalog.departments,
    variantesMantenidas: variantes.size,
  };
}

export function migrarCatalogo(catalog) {
  if (!catalog || !Array.isArray(catalog.departments)) return { catalog, changed: false };
  let changed = false;

  // Separar los vinos por tipo (solo la primera vez: después la categoría original ya no existe)
  for (const [departmentId, categoryName] of [
    ['roland-garros', 'VINOTECA/NEVERA'],
    ['wimbledon', 'VINOS'],
  ]) {
    if (separarVinos(catalog, departmentId, categoryName)) changed = true;
  }

  // Color en todas las categorías
  let paletteIndex = 0;
  for (const category of catalog.categories) {
    if (!category.color) {
      category.color = PALETTE[paletteIndex % PALETTE.length];
      changed = true;
    }
    paletteIndex += 1;
  }

  // Formato de caja y modo de pedido
  for (const article of catalog.articles) {
    if (!('unidadesPorCaja' in article)) {
      article.unidadesPorCaja = formatoPorDefecto(article, catalog.categories);
      changed = true;
    }
    if (!('unidadesPorPaquete' in article)) {
      article.unidadesPorPaquete = null;
      changed = true;
    }
    if (!article.modoPedido) {
      article.modoPedido = /PINCEL|TIJERAS|CELO|GRAPADORA|SUBRAYADOR|ROTULADOR/.test(normalized(article.name))
        ? 'unidades'
        : 'ambos';
      changed = true;
    }
  }

  // Correcciones de nombres muy claras (solo una vez).
  let aliasChanged = false;
  if (!catalog.nombresUnificados) {
    aliasChanged = aplicarAliases(catalog);
    catalog.nombresUnificados = true;
    changed = true;
  }
  if (!Array.isArray(catalog.nombresVariantes)) {
    catalog.nombresVariantes = [];
    changed = true;
  }
  const calendario = normalizarCalendario(catalog.calendar);
  if (JSON.stringify(calendario) !== JSON.stringify(catalog.calendar)) {
    catalog.calendar = calendario;
    changed = true;
  }

  // Roland Garros suma los productos repetidos (Refrescos nevera / Mini almacén).
  const roland = catalog.departments.find((d) => d.id === 'roland-garros');
  if (roland && !('sumarRepetidos' in roland)) {
    roland.sumarRepetidos = true;
    changed = true;
  }

  // Copia una sola vez los formatos preparados en Roland Garros al resto.
  if (!catalog.formatosSincronizados || aliasChanged) {
    sincronizarFormatos(catalog);
    catalog.formatosSincronizados = true;
    changed = true;
  }

  return { catalog, changed };
}

/**
 * Completa pedidos antiguos con el formato actual del artículo (sin modificar el JSON guardado).
 */
export function enriquecerPedido(order, catalog) {
  const articles = new Map((catalog.articles || []).map((a) => [a.id, a]));
  const categories = new Map((catalog.categories || []).map((c) => [c.id, c]));
  const department = (catalog.departments || []).find((d) => d.id === order.departmentId);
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
