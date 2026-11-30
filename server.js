// Steam Game Tier List Maker - local server.
// No dependencies: needs Node.js 18 or newer (for built-in fetch).
//
// It does two things:
//   1. Serves the files in ./public to your own browser.
//   2. Forwards one request to Steam's Web API, because Steam's API can't be
//      called directly from a web page.
//
// Your Steam API key is sent here with each import, used for that one request
// to Steam (over HTTPS), and never written to disk, logged or kept around.

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const HOST = '127.0.0.1'; // only this computer can connect
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_BODY = 4 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// The page may only load its own files and Steam's cover art.
const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob: https://cdn.akamai.steamstatic.com",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': CSP,
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const rel = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  const file = path.resolve(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 404, 'Not found', 'text/plain');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, data, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Request too large')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

class UserError extends Error {}

async function steamGet(iface, method, version, params) {
  const url = new URL(`https://api.steampowered.com/${iface}/${method}/${version}/`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (r.status === 401 || r.status === 403) throw new UserError('Steam rejected the API key. Check that you copied it correctly.');
  if (r.status === 429) throw new UserError('Steam is rate-limiting requests. Wait a minute and try again.');
  if (!r.ok) throw new UserError(`Steam returned an error (HTTP ${r.status}). Try again later.`);
  return r.json();
}

// Accepts a SteamID64, a profile URL (/profiles/<id> or /id/<name>), or a custom URL name.
async function resolveSteamId(input, key) {
  let s = String(input || '').trim();
  const m = s.match(/steamcommunity\.com\/(profiles|id)\/([^/?#]+)/i);
  if (m) {
    try { s = decodeURIComponent(m[2]); } catch { s = m[2]; }
  }
  if (/^7656\d{13}$/.test(s)) return s;
  if (!/^[A-Za-z0-9_-]{2,64}$/.test(s)) throw new UserError('That doesn\'t look like a SteamID64, profile URL or custom URL name.');
  const data = await steamGet('ISteamUser', 'ResolveVanityURL', 'v1', { key, vanityurl: s });
  if (data?.response?.success !== 1) throw new UserError(`Couldn't find a Steam profile with the custom URL "${s}".`);
  return data.response.steamid;
}

async function handleGames(req, res) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
    return send(res, 415, { error: 'Expected JSON' });
  }
  let body;
  try { body = await readJson(req); } catch (e) { return send(res, 400, { error: e.message }); }

  let key = String(body.key || '').trim();
  body.key = undefined;
  if (!/^[A-Fa-f0-9]{32}$/.test(key)) {
    return send(res, 400, { error: 'A Steam API key is 32 characters of 0-9 and A-F.' });
  }

  try {
    const steamId = await resolveSteamId(body.steamId, key);
    const data = await steamGet('IPlayerService', 'GetOwnedGames', 'v1', {
      key,
      steamid: steamId,
      include_appinfo: '1',
      include_played_free_games: '1',
      format: 'json',
    });
    key = null;
    const games = data?.response?.games;
    if (!Array.isArray(games)) {
      throw new UserError('Steam returned no games. Make sure your profile\'s "Game details" privacy setting is Public.');
    }
    const seen = new Set();
    const out = [];
    for (const g of games) {
      if (seen.has(g.appid)) continue;
      seen.add(g.appid);
      out.push({ appid: g.appid, name: g.name || `App ${g.appid}`, playtime: g.playtime_forever || 0 });
    }
    console.log(`Imported ${out.length} games.`);
    send(res, 200, { steamId, games: out });
  } catch (e) {
    key = null;
    if (e instanceof UserError) return send(res, 400, { error: e.message });
    console.error('Steam request failed:', e.name === 'TimeoutError' ? 'timed out' : e.message);
    send(res, 502, { error: 'Couldn\'t reach Steam. Check your internet connection and try again.' });
  }
}

const server = http.createServer((req, res) => {
  // Refuse requests addressed to any other host name (blocks DNS-rebinding tricks).
  if (!ALLOWED_HOSTS.has(String(req.headers.host || '').toLowerCase())) {
    return send(res, 403, 'Forbidden', 'text/plain');
  }
  const pathname = new URL(req.url, 'http://x').pathname;
  if (pathname === '/api/steam/games') {
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
    return void handleGames(req, res);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed', 'text/plain');
  serveStatic(req, res);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Close the other program or run with a different port, e.g.  $env:PORT=3001; node server.js`);
  } else {
    console.error(e);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Tier list maker running at http://localhost:${PORT}  (Ctrl+C to stop)`);
});
