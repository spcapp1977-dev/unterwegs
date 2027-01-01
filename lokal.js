// Kleiner Server für den eigenen Rechner oder jeden Node-Hoster: npm start
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = fileURLToPath(new URL('./public', import.meta.url));
const api = Object.fromEntries(await Promise.all(['fahrzeuge', 'westbahn', 'fahrt', 'wien', 'fahrplan', 'nachbarn', 'status'].map(async (n) => [`/api/${n}`, (await import(`./api/${n}.js`)).GET])));
const art = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://lokal');
    if (Object.hasOwn(api, url.pathname)) {
      const r = await api[url.pathname](new Request(url));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      return res.end(await r.text());
    }
    const datei = normalize(join(wurzel, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (!datei.startsWith(wurzel + sep)) throw new Error('außerhalb');
    const inhalt = await readFile(datei);
    res.writeHead(200, { 'content-type': art[extname(datei)] || 'application/octet-stream' });
    res.end(inhalt);
  } catch {
    res.writeHead(404).end('Nicht gefunden');
  }
}).listen(process.env.PORT || 3000, () => console.log(`Karte läuft auf http://localhost:${process.env.PORT || 3000}`));
