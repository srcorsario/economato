import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { initDb } from './src/db.js';
import { handleApi } from './src/api.js';
import { getUserFromRequest } from './src/auth.js';
import { renderHoja, renderResumenHoja } from './src/print.js';
import { formatFecha, html, redirect, todayMadrid } from './src/util.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

initDb();

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'",
  );
}

function serveFile(res, filePath, { download = false } = {}) {
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('No encontrado');
    return;
  }
  if (!stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('No encontrado');
    return;
  }
  securityHeaders(res);
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Length', stat.size);
  if (download) res.setHeader('Content-Disposition', 'attachment');
  fs.createReadStream(filePath).pipe(res);
}

function resolvePublic(pathname) {
  const decoded = decodeURIComponent(pathname);
  const target = path.resolve(PUBLIC_DIR, `.${decoded}`);
  if (target !== PUBLIC_DIR && !target.startsWith(PUBLIC_DIR + path.sep)) return null;
  return target;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }

    if (pathname === '/imprimir' || pathname === '/imprimir/resumen') {
      const user = getUserFromRequest(req);
      if (!user) return redirect(res, '/login');

      const fecha = url.searchParams.get('fecha') || todayMadrid();
      const mes = url.searchParams.get('mes') || todayMadrid().slice(0, 7);
      const departamento = url.searchParams.get('departamento') || 'todos';

      const page =
        pathname === '/imprimir'
          ? renderHoja({ user, fecha, departamento })
          : renderResumenHoja({ user, mes, departamento });

      securityHeaders(res);
      res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'unsafe-inline'; img-src data:; script-src 'self'; base-uri 'none'");
      return html(res, 200, page, { scripts: true });
    }

    if (pathname === '/' || pathname === '/index.html') {
      const user = getUserFromRequest(req);
      if (!user) return redirect(res, '/login');
      return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
    }

    if (pathname === '/login' || pathname === '/login.html') {
      const user = getUserFromRequest(req);
      if (user) return redirect(res, '/');
      return serveFile(res, path.join(PUBLIC_DIR, 'login.html'));
    }

    const filePath = resolvePublic(pathname);
    if (!filePath) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Acceso denegado');
      return;
    }
    return serveFile(res, filePath);
  } catch (err) {
    console.error('[server]', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Error interno del servidor');
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  const local = `http://localhost:${PORT}`;
  console.log('');
  console.log('  ECONOMATO · Pedidos internos');
  console.log(`  Servidor escuchando en ${local}`);
  if (HOST === '0.0.0.0') {
    for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
      for (const addr of addrs || []) {
        if (addr.family === 'IPv4' && !addr.internal) {
          console.log(`  Red local (${name}): http://${addr.address}:${PORT}`);
        }
      }
    }
  }
  console.log(`  Hoja del día: ${formatFecha(todayMadrid())}`);
  console.log('');
});
