/* server.js: a small server for playing online from a place of your own, such as Google AI Studio.
 * On GitHub Pages, or with the page opened from a folder, the game does not need it.
 *
 * It needs nothing but Node 18 or later, and does three things:
 *   1. It hands out the files of the game. Only what is listed in PUBLIC can be fetched.
 *   2. It carries the messages of online rooms, between the browsers and whoever runs the game.
 *   3. It runs the games of the rooms that are opened here. That part is server/table.js.
 *
 * To part 2 a message is a piece of text, which it keeps in memory until the other side has confirmed it.
 * There are two kinds of rooms. In one, a table of server/table.js is the host, and all browsers are guests.
 * In the other a browser is the host, as on a page without a server. Pages of earlier versions open these, and
 * so does a page that comes back to such a room. A browser in a room is a line:
 *
 *   GET  rooms/health        tells net.js that there is a relay here, and if it runs games and keeps them
 *   POST rooms/CODE/listen   { line, got, role, key, resume, open, seal }  opens a line, or picks it up again.
 *                            With `open` it makes a room here, if there is none with this code. `seal` is a copy
 *                            of the room from before a restart. The answer never ends. It brings one event per message, and a beat
 *                            every few seconds.
 *   POST rooms/CODE/send     { line, got, n, out }  brings messages, and answers a beat
 *   POST rooms/CODE/leave    the same, and then the line is closed
 *
 * `line` is a secret that the browser made up, and `got` is the number of the last message it has.
 * So when an answer breaks off, asking again brings whatever was missed. A line that says nothing
 * for a while is cut. When a browser that is the host says goodbye, the room goes with it. A table stays
 * for those who want to go on later, in memory or where table.js keeps it.
 *
 * A host who only falls silent has probably switched to another app, for instance to send somebody the
 * code. Phones put a page to sleep then, and its connections die. So the room waits, and so do the guests
 * in it. They are told { host: 'away' } and { host: 'back' }, and what they say meanwhile is kept.
 *
 * Rooms live in the memory of this process, and table.js can bring them back after a restart. Run one copy of the server (on Cloud Run: at most one
 * instance), because two players who reach different copies cannot find each other here.
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { openTables } = require('./server/table.js');

/* Nothing else can be fetched, whatever the address says. */
const PUBLIC = ['index.html', 'styles.css', 'src', 'vendor', 'icons', 'manifest.webmanifest', 'sw.js'];

/* What the server needs for itself. No browser gets it. */
const PRIVATE = ['server.js', 'server'];

const LIMITS = {
  beat: 4000,               // milliseconds between two beats
  quiet: 11000,             // a browser that has not answered for this long is gone
  away: 900000,             // but a room waits this long for its host, a quarter of an hour
  hours: 12,                // no room gets older than this
  rooms: 300,               // open at once
  guests: 26,               // in one room. Seven play and ten look on, the others may be coming back
  mute: 10000,              // milliseconds until a browser at a table has to have said something
  body: 1024 * 1024,        // bytes in one post
  backlog: 3000000,         // characters waiting for one browser
  memory: 50000000,         // characters waiting for all of them together
  posts: 400,               // from one browser between two beats
  joins: 200,               // new lines from one address in a minute. There are ten million codes
  // For the rooms whose games run here
  tables: true,             // false leaves every game to the browsers
  opens: 30,                // new rooms from one address in a minute
  misses: 40,               // different wrong codes from one address in a minute
  word: 20000,              // characters in one message to a table
  rest: 24,                 // hours that a room without people stays in memory, if it is kept nowhere else
  days: 14,                 // and so long in a file or a sealed copy
  files: 2000,              // rooms in the folder
  seal: 3000,               // milliseconds after a change until everybody gets a new sealed copy
  dir: null, secret: null   // DATA_DIR and ROOM_SECRET, see start()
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
  const opens = new Map();    // address -> new rooms in this minute
  const misses = new Map();   // address -> the wrong codes of this minute
  const tables = limit.tables ? openTables({ limit, tell, hangUp: line => drop(line) }) : null;
  let waiting = 0, beats = 0; // characters in all the queues together, and beats so far

  function newLine(room, number, secret) {
    const line = { room, number, secret, answer: null, queue: [], size: 0, sent: 0, seen: 0, posts: 0, heard: Date.now(), born: Date.now(), spoke: false };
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
    if (room.table) {
      room.guests.delete(line.number);
      room.table.left(line);
    } else if (line === room.host) {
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
  /* A new room is worth more than one whose host may never come back, or a table where nobody sits. */
  function makeRoom() {
    if (rooms.size < limit.rooms) return true;
    const since = room => (room.table ? room.table.empty : room.asleep && room.host.heard);      // 0 or false: in use
    const game = room => (room.table && room.table.IT.Room.playing() ? 1 : 0);                   // a waiting room goes before a game
    const idle = [...rooms.values()].filter(since).sort((a, b) => game(a) - game(b) || since(a) - since(b))[0];
    if (idle && idle.table) putAway(idle); else if (idle) drop(idle.host);
    return rooms.size < limit.rooms;
  }

  /* ---- Rooms with a table ---- */

  function seat(table) {
    const room = { code: table.code, table, guests: new Map(), next: 1, since: Date.now(), asleep: false };
    rooms.set(table.code, room);
    return room;
  }
  function putAway(room) {
    room.table.flush();
    rooms.delete(room.code);
    room.table.stop();
    room.guests.forEach(guest => drop(guest));
  }
  const counted = (map, address, most) => { map.set(address, (map.get(address) || 0) + 1); return map.get(address) <= most; };

  /* The room that somebody asks for: a new one, or one that is kept. Or a number, which is the answer if there is none. */
  function findTable(code, room, { open: key, seal, table: known }, address) {
    if (room && !room.table) {
      if (key) return 409;
      if (!known) return room;
      // Somebody comes back to a table, but a browser has opened a room with that code in the meantime. It must not hear
      // who they are. With a sealed copy they show that the code belongs to the table.
      const real = tables.find(code, seal);
      if (!real) return 404;
      drop(room.host);
      return seat(real);
    }
    if (room) {
      if (key && room.table.key !== key) return 409;
      const better = seal && tables.better(room.table, seal);
      if (!better) return room;
      putAway(room);
      return seat(better);
    }
    const wrong = misses.get(address) || misses.set(address, new Set()).get(address);
    if (!wrong.has(code) && wrong.size >= limit.misses) return 429;
    const kept = tables.find(code, seal);
    if (kept && key && kept.key !== key) { kept.stop(); return 409; }
    if (!kept && !key) { wrong.add(code); return 404; }
    if (!kept && (!/^\w{16,64}$/.test(key) || !counted(opens, address, limit.opens))) return 429;
    if (!makeRoom()) { if (kept) kept.stop(); return 503; }
    return seat(kept || tables.make(code, key));
  }

  /* These three answer with an HTTP status. listen() keeps the answer open instead. */
  function listen(code, { line: secret, got, role, key, resume, ...wish }, address, res) {
    let line = lines.get(secret), room = rooms.get(code);
    if (line ? line.room !== room : resume) return 404;
    if (!line) {
      // This also keeps strangers from finding a room by trying codes.
      joins.set(address, (joins.get(address) || 0) + 1);
      if (joins.get(address) > limit.joins) return 429;
      if (role === 'host') {
        if (room ? room.table || room.key !== key : tables && tables.has(code)) return 409;      // also if the table is only resting in its file
        if (room) drop(room.host, 'moved');           // the same host, back after a reload
        if (!makeRoom()) return 503;
        room = { code, key, guests: new Map(), next: 1, since: Date.now(), asleep: false };
        rooms.set(code, room);
        line = room.host = newLine(room, 0, secret);
      } else {
        if (tables) room = findTable(code, room, wish, address);
        if (!room) return 404;
        if (typeof room === 'number') return room;
        if (room.guests.size >= limit.guests) return 429;
        line = newLine(room, room.next++, secret);
        room.guests.set(line.number, line);
        if (room.table) room.table.came(line);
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
      line.spoke = true;
      if (room.table) { if (typeof text === 'string' && lines.has(secret)) room.table.hear(line, text); continue; }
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
      if (silent > (line === room.host ? limit.away : limit.quiet) || (room.table && !line.spoke && now - line.born > limit.mute) || (!room.table && now - room.since > limit.hours * 3600000)) drop(line);
      else if (silent > limit.quiet) { if (!room.asleep) fallAsleep(room); }
      else if (line.answer) line.answer.write(event({ beat: 1 }));
    }
    if (++beats % Math.ceil(60000 / limit.beat) === 0) everyMinute(now);
  }, limit.beat);
  function everyMinute(now) {
    for (const map of [joins, opens, misses]) map.clear();
    if (!tables) return;
    for (const room of [...rooms.values()]) {
      if (!room.table || !room.table.empty) continue;
      const idle = now - room.table.empty;
      // Nobody has ever sat down there, or it is in a file, or it is simply too old.
      if (idle > (!room.table.IT.Room.begun() ? 60000 : tables.files ? limit.away : limit.rest * 3600000)) putAway(room);
    }
    tables.sweep();
  }
  if (tables) tables.sweep();

  return {
    listen, send, leave, rooms, tables,
    health: JSON.stringify({ relay: 'island-traders', ...(tables && { tables: true, keeps: tables.keeps }) }),
    close() { clearInterval(timer); if (tables) tables.close(); }
  };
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
      return res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(relay.health);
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
  server.rooms = relay.rooms;           // for the tests
  server.flush = () => { if (relay.tables) relay.tables.flush(); };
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
  const server = create({ dir: process.env.DATA_DIR, secret: process.env.ROOM_SECRET });
  // Cloud Run and others say so before they stop us. That is time enough to hand out the last copies.
  const stop = () => { server.flush(); setTimeout(() => process.exit(0), 300); };
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, stop);
  server.on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    server.emit('close');
    if (port !== 3000 && String(port) === process.env.PORT) return start(3000);   // there is a proxy on it after all
    console.error(`Port ${port} is taken. Try another one: npm start -- --port ${port + 1}`);
    process.exitCode = 1;
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`Khantan is ready: http://localhost:${port}`);
    for (const { family, internal, address } of Object.values(os.networkInterfaces()).flat()) {
      if (family === 'IPv4' && !internal) console.log(`For others in the same network: http://${address}:${port}`);
    }
  });
}

/* For hosts that want a finished folder: dist/ with the game and this server in it. */
function build() {
  const dist = path.join(__dirname, 'dist');
  fs.rmSync(dist, { recursive: true, force: true });
  for (const name of [...PUBLIC, ...PRIVATE]) fs.cpSync(path.join(__dirname, name), path.join(dist, name), { recursive: true });
  console.log('The game is ready in dist/');
}

if (require.main === module) {
  if (process.argv.includes('--build')) build(); else start(choosePort(process.argv, process.env));
}

module.exports = { create, choosePort, PUBLIC, PRIVATE };
