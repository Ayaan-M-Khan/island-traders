/* server.js: a small server for playing online from a place of your own, such as Google AI Studio.
 * On GitHub Pages, or with the page opened from a folder, the game does not need it.
 *
 * It needs nothing but Node 18 or later, and does two things:
 *   1. It hands out the files of the game. Only what is listed in PUBLIC can be fetched.
 *   2. It is the relay that src/net.js looks for. It passes messages between the browsers in a room.
 *
 * The relay knows nothing about the game. To it a message is a piece of text, which it keeps in
 * memory until the other side has confirmed it, and never writes down. A browser in a room is a line:
 *
 *   GET  rooms/health        tells net.js that there is a relay here
 *   POST rooms/CODE/listen   { line, got, role, key, resume }  opens a line, or picks it up again.
 *                            The answer never ends. It brings one event per message, and a beat
 *                            every few seconds.
 *   POST rooms/CODE/send     { line, got, n, out }  brings messages, and answers a beat
 *   POST rooms/CODE/leave    the same, and then the line is closed
 *
 * `line` is a secret that the browser made up, and `got` is the number of the last message it has.
 * So when an answer breaks off, asking again brings whatever was missed. A line that says nothing
 * for a while is cut. When the host says goodbye, the room goes with it.
 *
 * A host who only falls silent has probably switched to another app, for instance to send somebody the
 * code. Phones put a page to sleep then, and its connections die. So the room waits, and so do the guests
 * in it. They are told { host: 'away' } and { host: 'back' }, and what they say meanwhile is kept.
 *
 * Rooms live in the memory of this process. Run one copy of the server (on Cloud Run: at most one
 * instance), because two players who reach different copies cannot find each other here.
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

/* Nothing else can be fetched, whatever the address says. */
const PUBLIC = ['index.html', 'styles.css', 'src', 'vendor', 'icons', 'manifest.webmanifest', 'sw.js'];

const LIMITS = {
  beat: 4000,               // milliseconds between two beats
  quiet: 11000,             // a browser that has not answered for this long is gone
  away: 900000,             // but a room waits this long for its host, a quarter of an hour
  hours: 12,                // no room gets older than this
  rooms: 300,               // open at once
  guests: 6,                // in one room. A game takes three, the others may be coming back
  body: 1024 * 1024,        // bytes in one post
  backlog: 3000000,         // characters waiting for one browser
  memory: 50000000,         // characters waiting for all of them together
  posts: 400,               // from one browser between two beats
  joins: 200                // new lines from one address in a minute. There are ten million codes
};

/* ---- 1. The files of the game --------------------------------------------------------------- */

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

const loaded = new Map();   // file -> { mark, tag, plain, packed }

/* Read a file, or take it from memory if it has not changed since. */
async function load(file) {
  const { size, mtimeMs } = await fs.promises.stat(file);
  const mark = size + '-' + mtimeMs, known = loaded.get(file);
  if (known && known.mark === mark) return known;
  const plain = await fs.promises.readFile(file);
  // The tag comes from the content, because some hosts give all files of every version the same date.
  const tag = `"${crypto.createHash('sha256').update(plain).digest('base64url').slice(0, 22)}"`;
  const entry = { mark, tag, plain, packed: zlib.gzipSync(plain) };
  loaded.set(file, entry);
  return entry;
}

async function sendFile(req, res, name) {
  const parts = name.split('/').filter(Boolean);
  if (!parts.length) parts.push('index.html');
  // Plain names only. That keeps out "..", dotfiles and anything else that is clever.
  if (!PUBLIC.includes(parts[0]) || !parts.every(p => /^\w[\w.-]*$/.test(p))) throw problem(404);
  const { tag, plain, packed } = await load(path.join(__dirname, ...parts)).catch(() => { throw problem(404); });
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding']), body = gzip ? packed : plain;
  // "no-cache" means: keep it, but ask each time whether it is still the same. sw.js depends on that.
  const headers = {
    'Content-Type': TYPES[path.extname(parts[parts.length - 1])] || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache', ETag: tag, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff'
  };
  if ((req.headers['if-none-match'] || '').includes(tag)) return res.writeHead(304, headers).end();
  if (gzip) headers['Content-Encoding'] = 'gzip';
  res.writeHead(200, { ...headers, 'Content-Length': body.length }).end(req.method === 'HEAD' ? undefined : body);
}

/* ---- 2. The relay ----------------------------------------------------------------------------- */

const event = data => `data: ${JSON.stringify(data)}\n\n`;

function openRelay(limit) {
  const rooms = new Map();    // code -> { code, key, host, guests, next, since }
  const lines = new Map();    // secret -> line
  const joins = new Map();    // address -> new lines in this minute
  let waiting = 0, beats = 0; // characters in all the queues together, and beats so far

  function newLine(room, number, secret) {
    const line = { room, number, secret, answer: null, queue: [], size: 0, sent: 0, seen: 0, posts: 0, heard: Date.now() };
    lines.set(secret, line);
    return line;
  }

  /* Number a message and send it. It stays in the queue until the browser says that it has arrived. */
  function tell(line, message) {
    if (!lines.has(line.secret)) return;
    const text = event({ n: ++line.sent, ...message });
    line.queue.push(text);
    line.size += text.length;
    waiting += text.length;
    if (line.answer) line.answer.write(text);
    if (line.size > limit.backlog || waiting > limit.memory) drop(line);
  }
  function confirm(line, got) {
    for (let n = line.sent - line.queue.length; n < got && line.queue.length; n++) {
      const { length } = line.queue.shift();
      line.size -= length;
      waiting -= length;
    }
  }

  /* Hang up. The host hears about a guest who goes. Without the host, everybody goes. */
  function drop(line, why) {
    if (!lines.delete(line.secret)) return;
    const { room, answer } = line;
    waiting -= line.size;
    if (answer) {
      answer.end(why ? event({ why }) : undefined);
      setTimeout(() => answer.destroy(), limit.quiet).unref();     // whoever does not read would keep it all in memory
    }
    if (line === room.host) {
      rooms.delete(room.code);
      room.guests.forEach(guest => drop(guest));
    } else {
      room.guests.delete(line.number);
      tell(room.host, { gone: line.number });
    }
  }

  function fallAsleep(room) {
    if (room.host.answer) room.host.answer.destroy();
    room.asleep = true;
    room.guests.forEach(guest => tell(guest, { host: 'away' }));
  }
  /* A sign of life. */
  function hear(line) {
    const { room } = line;
    line.heard = Date.now();
    if (line !== room.host || !room.asleep) return;
    room.asleep = false;
    room.guests.forEach(guest => tell(guest, { host: 'back' }));
  }
  /* A new room is worth more than one whose host may never come back. */
  function makeRoom() {
    const asleep = [...rooms.values()].filter(room => room.asleep).sort((a, b) => a.host.heard - b.host.heard)[0];
    if (asleep && rooms.size >= limit.rooms) drop(asleep.host);
    return rooms.size < limit.rooms;
  }

  /* These three answer with an HTTP status. listen() keeps the answer open instead. */
  function listen(code, { line: secret, got, role, key, resume }, address, res) {
    let line = lines.get(secret), room = rooms.get(code);
    if (line ? line.room !== room : resume) return 404;
    if (!line) {
      // This also keeps strangers from finding a room by trying codes.
      joins.set(address, (joins.get(address) || 0) + 1);
      if (joins.get(address) > limit.joins) return 429;
      if (role === 'host') {
        if (room && room.key !== key) return 409;
        if (room) drop(room.host, 'moved');           // the same host, back after a reload
        if (!makeRoom()) return 503;
        room = { code, key, guests: new Map(), next: 1, since: Date.now(), asleep: false };
        rooms.set(code, room);
        line = room.host = newLine(room, 0, secret);
      } else {
        if (!room) return 404;
        if (room.guests.size >= limit.guests) return 429;
        line = newLine(room, room.next++, secret);
        room.guests.set(line.number, line);
        if (room.asleep) tell(line, { host: 'away' });
      }
    }
    if (line.answer) line.answer.destroy();           // the old one broke off, we just had not noticed
    confirm(line, got);
    hear(line);
    line.answer = res;
    res.on('close', () => { if (line.answer === res) line.answer = null; });
    res.on('error', () => {});                        // a broken connection is not news here
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
    // Some proxies and browsers hold back the first bytes of an answer, so start with some padding.
    res.write(`: ${' '.repeat(2048)}\n\n${line.queue.join('')}`);
  }

  function send(code, { line: secret, got, n, out }) {
    const line = lines.get(secret);
    if (!line || line.room.code !== code) return 404;
    const { room } = line;
    hear(line);
    confirm(line, got);
    if (++line.posts > limit.posts) { drop(line); return 429; }
    if (!(n > line.seen)) return 204;                 // sent again, because our answer got lost
    line.seen = n;
    for (const [to, text] of Array.isArray(out) ? out : []) {
      const other = line === room.host ? room.guests.get(to) : room.host;
      if (!other || !lines.has(secret)) continue;
      if (text === null) { if (line === room.host) drop(other); }
      else if (typeof text === 'string') tell(other, line === room.host ? { text } : { from: line.number, text });
    }
    return 204;
  }

  function leave(code, body) {
    const status = send(code, body), line = lines.get(body.line);
    if (line && status === 204) drop(line);
    return status;
  }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const line of lines.values()) {
      line.posts = 0;
      const { room } = line, silent = now - line.heard;
      if (silent > (line === room.host ? limit.away : limit.quiet) || now - room.since > limit.hours * 3600000) drop(line);
      else if (silent > limit.quiet) { if (!room.asleep) fallAsleep(room); }
      else if (line.answer) line.answer.write(event({ beat: 1 }));
    }
    if (++beats % Math.ceil(60000 / limit.beat) === 0) joins.clear();
  }, limit.beat);

  return { listen, send, leave, close: () => clearInterval(timer) };
}

/* ---- 3. Requests ------------------------------------------------------------------------------- */

const problem = status => Object.assign(new Error(http.STATUS_CODES[status]), { status });

async function readBody(req, most) {
  if (req.headers['content-length'] > most) throw problem(413);
  const parts = [];
  let size = 0;
  for await (const part of req) {
    parts.push(part);
    if ((size += part.length) > most) throw problem(413);
  }
  try { return JSON.parse(Buffer.concat(parts)) || {}; } catch (e) { throw problem(400); }
}

/* The server, not listening yet. The options replace LIMITS, which is how the tests save time. */
function create(options) {
  const limit = { ...LIMITS, ...options }, relay = openRelay(limit);

  async function answer(req, res) {
    let name;
    try { name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (e) { throw problem(400); }
    const [, code, verb] = /^\/rooms\/(\w+)(?:\/(\w+))?$/.exec(name) || [];
    if (!code) {
      if (!['GET', 'HEAD'].includes(req.method)) throw problem(405);
      return sendFile(req, res, name);
    }
    if (code === 'health' && !verb) {
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{"relay":"island-traders"}');
    }
    if (!/^[A-Z0-9]{5}$/.test(code) || !['listen', 'send', 'leave'].includes(verb)) throw problem(404);
    if (req.method !== 'POST') throw problem(405);
    const body = await readBody(req, limit.body);
    if (!/^\w{16,64}$/.test(body.line)) throw problem(400);
    // Behind a proxy everybody has the proxy's address. The proxy adds the real one at the end of this
    // header. Whatever stands before it came with the request, so it may be made up.
    const address = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
    const status = relay[verb](code, body, address, res);
    if (status) res.writeHead(status).end();
  }

  const server = http.createServer((req, res) => {
    answer(req, res).catch(e => {
      if (!e.status && !req.aborted) console.error(e);    // a visitor who leaves halfway is not news
      if (res.headersSent || res.destroyed) return res.destroy();
      res.writeHead(e.status || 500, { 'Content-Type': 'text/plain', Connection: 'close' }).end(http.STATUS_CODES[e.status || 500]);
    });
  });
  server.keepAliveTimeout = 65000;      // longer than the proxies in front of us keep a connection
  server.maxConnections = 4000;
  server.on('close', relay.close);
  return server;
}

/* ---- 4. The command line -------------------------------------------------------------------------- */

/* Hosts such as Cloud Run say in PORT where to listen. In the preview of Google AI Studio a proxy has
 * that port (NGINX_PORT), and expects the app on another one. */
function choosePort(args, env) {
  const at = args.indexOf('--port'), asked = at < 0 ? (args.find(a => a.startsWith('--port=')) || '').slice(7) : args[at + 1];
  return [asked, env.PORT === env.NGINX_PORT ? env.DEFAULT_APP_PORT : env.PORT].map(Number).find(n => n > 0) || 3000;
}

function start(port) {
  const server = create();
  server.on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    server.emit('close');
    if (port !== 3000 && String(port) === process.env.PORT) return start(3000);   // there is a proxy on it after all
    console.error(`Port ${port} is taken. Try another one: npm start -- --port ${port + 1}`);
    process.exitCode = 1;
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`Island Traders is ready: http://localhost:${port}`);
    for (const { family, internal, address } of Object.values(os.networkInterfaces()).flat()) {
      if (family === 'IPv4' && !internal) console.log(`For others in the same network: http://${address}:${port}`);
    }
  });
}

/* For hosts that want a finished folder: dist/ with the game and this server in it. */
function build() {
  const dist = path.join(__dirname, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  for (const name of [...PUBLIC, 'server.js']) fs.cpSync(path.join(__dirname, name), path.join(dist, name), { recursive: true });
  console.log('The game is ready in dist/');
}

if (require.main === module) {
  if (process.argv.includes('--build')) build(); else start(choosePort(process.argv, process.env));
}

module.exports = { create, choosePort, PUBLIC };
