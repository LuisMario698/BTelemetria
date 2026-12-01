// Genera un Worker que lleva la página (dist/) embebida, sin usar "assets".
// Útil donde la subida de assets de wrangler no funciona (p. ej. detrás de un
// proxy que reescribe el header Authorization). Uso: npm run deploy:embedded
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const DIST = new URL('../dist/', import.meta.url).pathname
const OUT = new URL('../.worker/', import.meta.url).pathname
const TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  json: 'application/json',
  png: 'image/png',
  ico: 'image/x-icon',
}

const files = {}
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full)
    else {
      const ext = name.split('.').pop()
      files['/' + relative(DIST, full)] = { type: TYPES[ext] ?? 'application/octet-stream', b64: readFileSync(full).toString('base64') }
    }
  }
}
walk(DIST)

const worker = `const FILES = ${JSON.stringify(files)};
const cache = new Map();
function body(path) {
  if (!cache.has(path)) cache.set(path, Uint8Array.from(atob(FILES[path].b64), (c) => c.charCodeAt(0)));
  return cache.get(path);
}
export default {
  fetch(request) {
    const url = new URL(request.url);
    let path = url.pathname === '/' ? '/index.html' : url.pathname;
    if (!FILES[path]) path = '/index.html'; // SPA
    const immutable = path.startsWith('/assets/');
    return new Response(body(path), {
      headers: {
        'content-type': FILES[path].type,
        'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
      },
    });
  },
};
`
mkdirSync(OUT, { recursive: true })
writeFileSync(join(OUT, 'index.js'), worker)
console.log(`Worker con ${Object.keys(files).length} archivos -> .worker/index.js (${(worker.length / 1024).toFixed(0)} KB)`)
