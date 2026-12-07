/**
 * Aplica las migraciones de catálogo a los seed de ambos modos.
 *
 * Uso: node herramientas/migrar_seeds.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrarCatalogo } from '../src/catalogo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const nodeSeedPath = path.join(ROOT, 'data', 'seed.json');
const nodeSeed = JSON.parse(fs.readFileSync(nodeSeedPath, 'utf8'));
const nodeMigration = migrarCatalogo(nodeSeed);
fs.writeFileSync(nodeSeedPath, JSON.stringify(nodeSeed, null, 1) + '\n', 'utf8');

const githubSeedPath = path.join(ROOT, 'github', 'data', 'seed.json');
const githubSeed = JSON.parse(fs.readFileSync(githubSeedPath, 'utf8'));
const githubMigration = migrarCatalogo(githubSeed.catalog);
fs.writeFileSync(githubSeedPath, JSON.stringify(githubSeed) + '\n', 'utf8');

console.log('Seed local:', nodeMigration.changed ? 'actualizado' : 'sin cambios');
console.log('Seed GitHub:', githubMigration.changed ? 'actualizado' : 'sin cambios');
console.log('Categorías local:', nodeSeed.categories.length, '| GitHub:', githubSeed.catalog.categories.length);
