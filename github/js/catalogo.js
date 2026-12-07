/**
 * Migraciones y valores por defecto del catálogo.
 *
 * - Añade color a las categorías.
 * - Separa los vinos de Roland Garros y Wimbledon en tintos, blancos, rosados y burbujas.
 * - Añade el formato de caja y el modo de pedido a los artículos.
 *
 * Es idempotente: se puede ejecutar en cada arranque sin duplicar nada.
 */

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

function normalized(name) {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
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

export function migrarCatalogo(catalog) {  if (!catalog || !Array.isArray(catalog.departments)) return { catalog, changed: false };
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

  return { catalog, changed };
}

/**
 * Completa pedidos antiguos con el formato actual del artículo (sin modificar el JSON guardado).
 */
export function enriquecerPedido(order, catalog) {
  const articles = new Map((catalog.articles || []).map((a) => [a.id, a]));
  const categories = new Map((catalog.categories || []).map((c) => [c.id, c]));
  return {
    ...order,
    items: (order.items || []).map((item) => {
      const article = articles.get(item.articleId);
      const category = article?.categoryId ? categories.get(article.categoryId) : null;
      return {
        ...item,
        unidadesPorCaja: item.unidadesPorCaja ?? article?.unidadesPorCaja ?? null,
        modoPedido: item.modoPedido || article?.modoPedido || 'ambos',
        categoryColor: item.categoryColor ?? category?.color ?? null,
      };
    }),
  };
}
