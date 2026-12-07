// Development preview only. Deploy the allowlisted dist/ directory, not this server.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const root = resolve(process.env.SERVE_DIST ? 'dist' : '.');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const allowed = /^(index\.html|app\.js|intro\.js|password-import\.js|crypto\.js|styles\.css|assets\/fonts\/[\w.-]+)$/;
http.createServer(async (request, response) => {
  try {
    let pathname = decodeURIComponent(new URL(request.url, 'http://preview.local').pathname).replace(/^\//, '');
    // Emulate GitHub Pages project paths in the browser test suite.
    pathname = pathname.replace(/^Password-Manager\//, '');
    if (!pathname) pathname = 'index.html';
    const path = resolve(root, pathname);
    if (!allowed.test(pathname) || !path.startsWith(root + sep)) {
      response.writeHead(404); response.end('Not found'); return;
    }
    const body = await readFile(path);
    response.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    response.end(body);
  } catch {
    response.writeHead(404); response.end('Not found');
  }
}).listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log(`Vault preview on port ${process.env.PORT || 3000}`));
