/* net.test.js: the way from one browser to another. server.js on its own, and src/net.js in real pages.
 *
 *   node --test tests/net.test.js                                  the server, and pages that use it
 *   PEER=/some/folder/node_modules/peer node --test tests/net.test.js    also straight from browser to browser
 *
 * The pages need Playwright with Chromium. The direct way needs a meeting point as well, and a test
 * should not lean on the public one. So install your own somewhere outside this folder, with
 * `npm install peer`, and say in PEER where it is. Whatever is missing is skipped, and says so.
 *
 * All waiting times are short here, so that a lost connection takes a second and not a quarter of a minute.
 */
'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { create, choosePort, PUBLIC, PRIVATE } = require('../server.js');
const { launch, mortal, missing, PATIENCE } = require('./browser/engines.js');

const ROOT = path.join(__dirname, '..');
const SHORT = { beat: 400, quiet: 2400, away: 6000 };          // for the server
const TIMES = { beat: 400, quiet: 2400, dial: 3000, knock: 700, prove: 500, open: 5000, search: 10000 };   // for net.js
const sleep = ms => new Promise(done => setTimeout(done, ms));
const big = '*'.repeat(60000);

async function until(what, test, most = 15000 * PATIENCE) {
  for (const end = Date.now() + most; Date.now() < end; await sleep(25)) {
    const found = await test();
    if (found) return found;
  }
  assert.fail('waited in vain for ' + what);
}

/* A server that is listening, with its address. */
const servers = [];
async function serve(server, where = '127.0.0.1') {
  await new Promise(done => server.listen(0, where, done));
  server.url = `http://127.0.0.1:${server.address().port}/`;
  servers.push(server);
  return server;
}
/* A port that nobody has. */
const freePort = () => new Promise(done => {
  const server = http.createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => done(port)); });
});
after(() => {
  for (const server of servers) { server.close(); server.closeAllConnections(); }
  setImmediate(() => process.exit());                         // a PeerServer cannot be closed
});

/* ---- 1. The server by itself -------------------------------------------------------------------- */

/* The address exactly as it is written here. fetch() would tidy it up first. */
const raw = (server, address, options = {}) => new Promise((done, fail) => {
  const { port } = server.address();
  const req = http.request({ host: '127.0.0.1', port, path: address, ...options }, res => {
    const parts = [];
    res.on('data', part => parts.push(part)).on('end', () => done({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
  });
  req.on('error', fail);
  req.end(options.body);
});

/* A browser as the relay sees it, without a browser. */
let made = 0;
function caller(server, code) {
  const line = `line${++made}`.padEnd(20, '0'), heard = [];
  let n = 0, cut = null;
  const post = (verb, body, headers) => fetch(`${server.url}rooms/${code}/${verb}`, { method: 'POST', body: JSON.stringify({ line, ...body }), headers, signal: verb === 'listen' ? cut.signal : undefined });
  const me = {
    line, heard, ended: false, got: 0,
    /* Starts listening, and returns the HTTP status. */
    async listen(hello = {}, headers) {
      cut = new AbortController();
      const answer = await post('listen', { got: me.got, ...hello }, headers);
      me.ended = false;
      if (answer.ok) read(answer.body).catch(() => {}).then(() => { me.ended = true; });
      return answer.status;
    },
    async send(...out) { return (await post('send', { got: me.got, n: ++n, out })).status; },
    async again(at, ...out) { return (await post('send', { got: me.got, n: at, out })).status; },
    async leave() { return (await post('leave', { got: me.got, n: ++n })).status; },
    hangUp() { cut.abort(); },
    texts: () => heard.filter(m => m.text).map(m => m.text)
  };
  async function read(body) {
    let text = '';
    for await (const part of body) {
      const events = (text + Buffer.from(part)).split('\n\n');
      text = events.pop();
      for (const e of events) {
        if (!e.startsWith('data: ')) continue;
        const message = JSON.parse(e.slice(6));
        if (message.n) me.got = message.n;
        if (message.beat) me.send().catch(() => {}); else heard.push(message);
      }
    }
  }
  return me;
}

describe('the server', { concurrency: true }, () => {
  it('hands out the game, packed and with the right types', async () => {
    const server = await serve(create());
    for (const [address, type] of [['/', 'text/html'], ['/index.html', 'text/html'], ['/?x=1', 'text/html'], ['/styles.css', 'text/css'], ['/src/main.js', 'text/javascript'], ['/vendor/peerjs.min.js', 'text/javascript']]) {
      const answer = await raw(server, address);
      assert.equal(answer.status, 200, address);
      assert.ok(answer.headers['content-type'].startsWith(type), address);
      assert.equal(answer.headers['x-content-type-options'], 'nosniff');
    }
    const plain = await raw(server, '/src/rules.js'), packed = await raw(server, '/src/rules.js', { headers: { 'accept-encoding': 'gzip' } });
    assert.deepEqual(plain.body, fs.readFileSync(path.join(ROOT, 'src/rules.js')));
    assert.deepEqual(require('node:zlib').gunzipSync(packed.body), plain.body);
    assert.equal((await raw(server, '/src/rules.js', { headers: { 'if-none-match': plain.headers.etag } })).status, 304);
    const head = await raw(server, '/', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
  });

  it('hands out what makes an app of it, and no browser may keep that without asking', async () => {
    const server = await serve(create()), manifest = await raw(server, '/manifest.webmanifest'), worker = await raw(server, '/sw.js');
    assert.deepEqual([manifest.status, manifest.headers['content-type']], [200, 'application/manifest+json']);
    assert.deepEqual([worker.status, worker.headers['content-type']], [200, 'text/javascript; charset=utf-8']);
    for (const { headers } of [manifest, worker, await raw(server, '/')]) {
      assert.equal(headers['cache-control'], 'no-cache');
      assert.match(headers.etag, /^"[\w-]{22}"$/);
    }
    const { icons, start_url: start, scope, id } = JSON.parse(manifest.body);
    for (const address of [start, scope, id, ...icons.map(icon => icon.src)]) assert.doesNotMatch(address, /^\/|:/, 'the page may live in a folder');
    for (const { src, sizes, type } of icons) {
      const { status, headers, body } = await raw(server, '/' + src);
      assert.deepEqual([status, headers['content-type']], [200, type], src);
      assert.equal(`${body.readUInt32BE(16)}x${body.readUInt32BE(20)}`, sizes, src);      // where a PNG says how big it is
    }
  });

  it('hands out nothing else', async () => {
    const server = await serve(create());
    for (const address of ['/server.js', '/server', '/server/table.js', '/src/../server/table.js', '/dist/server.js', '/data/AAAAA.json', '/package.json', '/README.md', '/metadata.json', '/.gitignore', '/.git/config', '/tests/net.test.js', '/src', '/src/', '/src/nothing.js', '/icons', '/icons/', '/icons/nothing.png', '/docs/mockups/1-main-board.jpg', '/AGENTS.md', '/package-lock.json',
      '/src/../server.js', '/src/%2e%2e/server.js', '/src/%2e%2e%2fserver.js', '/src/..%5cserver.js', '/%2e%2e/%2e%2e/etc/passwd', '/../../../../etc/passwd', '//etc/passwd', '/src/.%00', '/src/main.js%00.html', '/src/.env']) {
      assert.equal((await raw(server, address)).status, 404, address);
    }
    assert.equal((await raw(server, '/%')).status, 400);
    assert.equal((await raw(server, '/index.html', { method: 'POST' })).status, 405);
    assert.equal((await raw(server, '/src/main.js', { method: 'DELETE' })).status, 405);
  });

  it('passes messages on, in both directions and in order', async () => {
    const server = await serve(create(SHORT)), host = caller(server, 'AAAAA'), one = caller(server, 'AAAAA'), two = caller(server, 'AAAAA');
    assert.equal(await one.listen(), 404, 'no room yet');
    assert.equal(await host.listen({ role: 'host', key: 'k' }), 200);
    assert.equal(await one.listen(), 200);
    assert.equal(await two.listen(), 200);
    for (let i = 0; i < 20; i++) assert.equal(await one.send([0, 'a' + i], [0, 'b' + i]), 204);
    await two.send([0, big]);
    await until('the messages to the host', () => host.heard.length === 41);
    assert.deepEqual(host.heard.filter(m => m.from === 1).map(m => m.text), Array.from({ length: 20 }, (_, i) => ['a' + i, 'b' + i]).flat());
    assert.equal(host.heard.find(m => m.from === 2).text, big);
    await host.send([1, 'to one'], [2, 'to two'], [9, 'to nobody'], [1, big], 'nonsense', [2, 17]);
    await until('the messages to the guests', () => one.texts().length === 2 && two.texts().length === 1);
    assert.deepEqual([one.texts(), two.texts()], [['to one', big], ['to two']]);

    await host.send([2, null]);
    await until('the host to hang up on two', () => two.ended);
    await one.leave();
    await until('the host to hear about both', () => host.heard.filter(m => m.gone).length === 2);
    assert.deepEqual(host.heard.filter(m => m.gone).map(m => m.gone), [2, 1]);
  });

  it('loses nothing when an answer breaks off, and delivers nothing twice', async () => {
    const server = await serve(create(SHORT)), host = caller(server, 'AAAAA'), guest = caller(server, 'AAAAA');
    await host.listen({ role: 'host', key: 'k' });
    await guest.listen();
    await guest.send([0, 'one']);
    await until('the first message', () => host.texts().length === 1);
    host.hangUp();
    await until('the end', () => host.ended);
    await guest.send([0, 'two']);
    await guest.again(2, [0, 'two']);          // a browser repeats a post that it has heard nothing back from
    await guest.again(1, [0, 'one']);
    await guest.send([0, 'three']);
    assert.equal(await host.listen({ role: 'host', key: 'k', resume: true }), 200);
    await until('the rest', () => host.texts().length >= 3);
    await sleep(100);
    assert.deepEqual(host.texts(), ['one', 'two', 'three']);
    server.closeAllConnections();               // what a proxy does when an answer takes too long
    await until('the end', () => host.ended && guest.ended);
    await guest.listen({ resume: true });
    await host.listen({ role: 'host', key: 'k', resume: true });
    await host.send([1, 'still there?']);
    await until('the answer', () => guest.texts().length === 1);
  });

  it('keeps a room for its host', async () => {
    const server = await serve(create(SHORT)), host = caller(server, 'AAAAA'), guest = caller(server, 'AAAAA'), thief = caller(server, 'AAAAA'), again = caller(server, 'AAAAA');
    await host.listen({ role: 'host', key: 'mine' });
    await guest.listen();
    assert.equal(await thief.listen({ role: 'host', key: 'another' }), 409);
    assert.equal(await thief.listen({ role: 'host' }), 409);
    assert.equal(await thief.send([1, 'I am the host']), 404, 'not without a line of their own');
    assert.equal(await again.listen({ role: 'host', key: 'mine' }), 200, 'the same host after a reload');
    await until('the old line to end', () => host.ended && guest.ended);
    assert.deepEqual(host.heard.at(-1), { why: 'moved' });
    assert.equal(await guest.listen({ resume: true }), 404, 'guests have to knock again');
    assert.equal(await guest.listen(), 200);
    await again.leave();
    await until('the room to close', () => guest.ended);
    assert.equal(await thief.listen({ role: 'host', key: 'another' }), 200, 'then the code is free');
  });

  it('cuts a line that has gone silent', async () => {
    const server = await serve(create({ beat: 50, quiet: 200, away: 600 })), host = caller(server, 'AAAAA'), guest = caller(server, 'AAAAA');
    await host.listen({ role: 'host', key: 'k' });
    await guest.listen();
    guest.hangUp();
    await until('the host to hear about it', () => host.heard.some(m => m.gone === 1), 2000);
    assert.equal(await guest.listen({ resume: true }), 404);
    host.hangUp();
    await sleep(1000);
    assert.equal(await guest.listen(), 404, 'without a host there is no room');
  });

  it('keeps the room of a host who has fallen silent, and everybody in it', async () => {
    const server = await serve(create({ beat: 50, quiet: 300, rooms: 1 })), host = caller(server, 'AAAAA'), guest = caller(server, 'AAAAA'), late = caller(server, 'AAAAA');
    const news = p => p.heard.filter(m => m.host).map(m => m.host);
    await host.listen({ role: 'host', key: 'k' });
    await guest.listen();
    host.hangUp();
    await until('the guest to be told', () => news(guest).join() === 'away', 2000);
    assert.equal(await late.listen(), 200);
    await late.send([0, 'hello']);
    await until('the newcomer to be told', () => news(late).join() === 'away', 2000);
    await sleep(500);                                         // longer than anybody else may be silent
    assert.equal(await host.listen({ role: 'host', key: 'k', resume: true }), 200);
    await until('everybody to hear of it', () => [guest, late].every(p => news(p).join() === 'away,back'), 2000);
    await until('what was said meanwhile', () => host.texts().join() === 'hello');
    await host.send([1, 'on we go']);
    await until('the message', () => guest.texts().length === 1);

    // With all rooms in use, one that only waits has to go.
    const other = caller(server, 'BBBBB');
    assert.equal(await other.listen({ role: 'host', key: 'x' }), 503);
    host.hangUp();
    await until('the host to be away again', () => news(guest).length === 3, 2000);
    assert.equal(await other.listen({ role: 'host', key: 'x' }), 200);
  });

  it('has room for six guests, also if all of them come back before it has noticed that they were gone', async () => {
    const server = await serve(create(SHORT)), host = caller(server, 'AAAA7'), message = '*'.repeat(20000);
    await host.listen({ role: 'host', key: 'k' });
    for (let round = 0; round < 2; round++) {
      const guests = Array.from({ length: 6 }, () => caller(server, 'AAAA7'));
      assert.deepEqual(await Promise.all(guests.map(guest => guest.listen())), Array(6).fill(200));
      // What the host says to everybody after one move, and the first look at a game on the largest island is as long as this.
      // (On a busy computer an answer to a beat can overtake it here, and then it does not count. So say it again.)
      await until('the message', async () => {
        await host.send(...guests.map((guest, i) => [6 * round + i + 1, message]));
        return guests.every(guest => guest.texts().length);
      });
      guests.forEach(guest => guest.hangUp());
    }
  });

  it('has limits', async () => {
    const server = await serve(create({ ...SHORT, rooms: 2, guests: 1, body: 5000, joins: 6, posts: 30, backlog: 9000, memory: 20000 }));
    const post = (address, body) => raw(server, address, { method: 'POST', body });
    assert.equal((await post('/rooms/AAAAA/listen', 'x'.repeat(6000))).status, 413);
    assert.equal((await post('/rooms/AAAAA/listen', '{')).status, 400);
    assert.equal((await post('/rooms/AAAAA/listen', '{"line":"short"}')).status, 400);
    assert.equal((await post('/rooms/AAAAA/listen', 'null')).status, 400);
    assert.equal((await post('/rooms/AAAAA/burn', '{}')).status, 404);
    assert.equal((await post('/rooms/aaaaa/listen', '{}')).status, 404);
    assert.equal((await raw(server, '/rooms/AAAAA/listen')).status, 405);

    const from = address => ({ 'x-forwarded-for': `made up, ${address}` });
    const host = caller(server, 'AAAAA'), other = caller(server, 'BBBBB'), guest = caller(server, 'AAAAA');
    assert.equal(await host.listen({ role: 'host', key: 'k' }, from(1)), 200);
    assert.equal(await other.listen({ role: 'host', key: 'k' }, from(1)), 200);
    assert.equal(await caller(server, 'CCCCC').listen({ role: 'host', key: 'k' }, from(1)), 503);
    assert.equal(await guest.listen({}, from(1)), 200);
    assert.equal(await caller(server, 'AAAAA').listen({}, from(1)), 429, 'one guest is enough here');

    // Somebody tries codes, and says that they are somebody else each time.
    const tries = [];
    for (let i = 0; i < 8; i++) tries.push(await caller(server, 'DDDDD').listen({}, { 'x-forwarded-for': `${i}.0.0.1, 9.9.9.9` }));
    assert.deepEqual(tries, [404, 404, 404, 404, 404, 404, 429, 429]);

    // A guest who does not listen any more cannot fill up the memory. The room goes on without them.
    guest.hangUp();
    for (let i = 0; i < 4; i++) await host.send([1, '#'.repeat(3000)]);
    await until('the end of that guest', () => host.heard.some(m => m.gone === 1));
    for (let i = 0; i < 60; i++) await other.send([0, 'flood']);
    await until('the end of that room', () => other.ended);
  });

  it('forgets what it kept for rooms that have closed', async () => {
    const server = await serve(create({ ...SHORT, memory: 3000, joins: 1000 }));
    for (let i = 0; i < 60; i++) {
      const host = caller(server, 'AAAAA'), guests = [1, 2, 3].map(() => caller(server, 'AAAAA'));
      await host.listen({ role: 'host', key: 'k' });
      for (const guest of guests) await guest.listen();
      await host.leave();
    }
    const host = caller(server, 'AAAAA'), guest = caller(server, 'AAAAA');
    await host.listen({ role: 'host', key: 'k' });
    await guest.listen();
    await host.send([1, 'x'.repeat(1000)]);
    await until('a message that still fits', () => guest.texts().length === 1);
  });

  it('can be built into a folder of its own', async () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'island-'));
    after(() => fs.rmSync(copy, { recursive: true, force: true }));
    for (const name of [...PUBLIC, ...PRIVATE]) fs.cpSync(path.join(ROOT, name), path.join(copy, name), { recursive: true });
    execFileSync(process.execPath, ['server.js', '--build'], { cwd: copy, stdio: 'pipe' });
    const server = await serve(require(path.join(copy, 'dist', 'server.js')).create());
    const page = (await raw(server, '/')).body.toString();
    for (const [, file] of page.matchAll(/(?:src|href)="([\w./-]+\.\w+)"/g)) assert.equal((await raw(server, '/' + file)).status, 200, file);
    for (const file of ['manifest.webmanifest', 'sw.js']) assert.equal((await raw(server, '/' + file)).status, 200, file);
    assert.equal((await raw(server, '/rooms/health')).body.toString(), '{"relay":"island-traders","tables":true,"keeps":false}');
  });

  it('finds the port that it is meant to use', () => {
    assert.equal(choosePort([], {}), 3000);
    assert.equal(choosePort([], { PORT: '8080' }), 8080);
    assert.equal(choosePort(['--port', '4000'], { PORT: '8080' }), 4000);
    assert.equal(choosePort(['--port=4001'], {}), 4001);
    assert.equal(choosePort(['--port', 'x'], { PORT: 'y' }), 3000);
    const studio = { NGINX_PORT: '8080', DEFAULT_APP_PORT: '3000' };
    assert.equal(choosePort([], { ...studio, PORT: '8080' }), 3000, 'the preview: a proxy has that port');
    assert.equal(choosePort([], studio), 3000);
    assert.equal(choosePort([], { DEFAULT_APP_PORT: '3000', PORT: '8080' }), 8080, 'published: no proxy');
  });

  it('starts from the command line, and says where', async () => {
    /* Runs server.js until it is ready or gives up, or for ten seconds. Windows wants to know where it lives (SystemRoot). */
    const run = (args, env) => new Promise(done => {
      const child = spawn(process.execPath, [path.join(ROOT, 'server.js'), ...args], { env: { PATH: process.env.PATH, ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }), ...env } });
      const stop = () => child.kill(), timer = setTimeout(stop, 10000);
      let text = '';
      // One that gets no port ends by itself, and says so with its exit code. Do not get in the way of that.
      for (const out of [child.stdout, child.stderr]) out.on('data', part => { text += part; if (/is ready/.test(text)) setTimeout(stop, 200); });
      child.on('close', code => { clearTimeout(timer); done({ text, code }); });
    });
    // On all addresses, as server.js does. Windows lets two programs share a port if one of them has only 127.0.0.1.
    const { port } = (await serve(http.createServer(), '0.0.0.0')).address(), other = await freePort();
    const [taken, moved, free] = await Promise.all([
      run(['--port', port], {}),
      run([], { PORT: port }),                                // a host's proxy is there already, so it goes to 3000
      run(['--port', other], { PORT: port })
    ]);
    assert.deepEqual(taken, { text: `Port ${port} is taken. Try another one: npm start -- --port ${port + 1}\n`, code: 1 });
    assert.match(moved.text, /http:\/\/localhost:3000\n|^Port 3000 is taken/);
    assert.match(free.text, new RegExp(`^Khantan is ready: http://localhost:${other}\n`));
    for (const { family, internal, address } of Object.values(os.networkInterfaces()).flat()) {
      if (family === 'IPv4') assert.equal(free.text.includes(`http://${address}:${other}\n`), !internal, 'the address for the same Wi-Fi');
    }
  });
});

/* ---- 2. net.js in real pages ------------------------------------------------------------------------ */

/* The same server, but its page has nothing on it except net.js. */
const PAGE = '<!DOCTYPE html><title>net.js</title><link rel="icon" href="data:,"><script src="vendor/peerjs.min.js"></script><script src="src/net.js"></script>';
function bare(server) {
  return http.createServer((req, res) => {
    if (req.url === '/') res.writeHead(200, { 'Content-Type': 'text/html' }).end(PAGE); else server.emit('request', req, res);
  }).on('close', () => server.close());
}
/* A folder on the web: the same files, but no relay. That is what GitHub Pages is like. */
function bareFolder() {
  const server = create();
  return bare(server).prependListener('request', req => { if (req.url.startsWith('/rooms/')) req.url = '/nothing/here'; });
}

function load(...places) {
  for (const where of places) {
    try { return require(where()); } catch (e) { /* look in the next place */ }
  }
  return null;
}
const peer = load(() => process.env.PEER || 'peer');

/* Runs in the page: everything that net.js says is written down in `seen`. */
function prepare({ times, broker }) {
  if (location.protocol === 'about:') return;
  addEventListener('DOMContentLoaded', () => {
    if (location.protocol === 'about:') return;             // in Firefox the first page is an empty one under this address
    Object.assign(IT.Net.times, times);
    IT.Net.broker = broker;
  });
  window.seen = { status: [], errors: [], keys: [], got: [], left: [], beats: 0 };
  const lines = [];
  const number = line => (lines.includes(line) ? lines.indexOf(line) : lines.push(line) - 1);
  const onStatus = (status, error, key) => { seen.status.push(status); if (error) { seen.errors.push(error); seen.keys.push(key); } };
  window.host = code => {
    window.link = IT.Net.host({
      code, onStatus, onBeat: () => { seen.beats++; }, onLeave: line => seen.left.push(number(line)),
      onMessage(line, data) {
        seen.got.push([number(line), data]);
        if ('echo' in data) link.send(line, { heard: data.echo });
        if (data.hangUp) link.drop(line);
      }
    });
    window.tell = (to, data) => link.send(lines[to], data);
  };
  window.join = code => {
    window.link = IT.Net.join({ code, onStatus, onMessage: data => seen.got.push(data) });
    window.tell = data => link.send(data);
  };
}

describe('net.js', { concurrency: 4 }, () => {
  let browser, relay, folder, broker = null;

  before(async () => {
    browser = await launch();
    if (typeof browser === 'string') return;
    relay = await serve(bare(create({ ...SHORT, joins: 5000 })));
    folder = await serve(bareFolder());
    if (!peer) return;
    const place = { host: '127.0.0.1', path: '/' };
    const meeting = await new Promise(done => peer.PeerServer({ ...place, port: 0, expire_timeout: 600, cleanup_out_msgs: 200 }, done));
    broker = { ...place, port: meeting.address().port, secure: false, config: { iceServers: [] } };
  });
  after(() => browser.close && browser.close());

  const problems = [];
  /* A page that has loaded nothing but net.js, in a browser window of its own. */
  async function open(server, where = browser) {
    const context = await where.newContext();
    await context.addInitScript(prepare, { times: TIMES, broker: broker || { host: '127.0.0.1', port: 9, secure: false } });
    const page = await context.newPage();
    page.on('pageerror', e => { if (e.message !== 'WebSocket port 9 blocked') problems.push(e.message); });      // what WebKit says about the port where nobody is
    await page.goto(server.url);
    return {
      page, context,
      run: (what, ...args) => page.evaluate(([name, args]) => { window[name](...args); }, [what, args]),
      seen: () => page.evaluate(() => seen),
      status: (...wanted) => until('the status ' + wanted, async () => wanted.includes((await page.evaluate(() => seen.status)).at(-1))).catch(async e => { e.message += ', only ' + JSON.stringify(await page.evaluate(() => [navigator.onLine, seen.status, seen.errors])); throw e; }),
      got: n => until(n + ' messages', async () => { const { got } = await page.evaluate(() => seen); return got.length >= n && got; }),
      close: () => context.close()
    };
  }
  /* One scenario, in a room of its own. */
  let rooms = 0;
  const LETTERS = 'CDFGHJKMNPQRTVWXY';
  function scene(name, needs, play) {
    it(name, { timeout: 60000 * PATIENCE }, async t => {
      if (typeof browser === 'string') return t.skip(browser);
      if (needs.includes('offline') && missing('offline')) return t.skip(missing('offline'));
      if (needs.includes('direct') && missing('webrtc')) return t.skip(missing('webrtc'));
      if (needs.includes('direct') && !peer) return t.skip('No meeting point. Set PEER, see the top of this file');
      const code = 'TEST'.replace(/[ES]/g, '5').slice(0, 3) + LETTERS[Math.floor(rooms / 17)] + LETTERS[rooms++ % 17];
      await play(code, t);
    });
  }

  for (const way of ['relay', 'direct']) {
    const at = () => (way === 'relay' ? relay : folder);

    scene(way + ': a host and two guests talk', [way], async code => {
      const [host, one, two] = await Promise.all([open(at()), open(at()), open(at())]);
      await host.run('host', code);
      await host.status('open');
      await Promise.all([one.run('join', code), two.run('join', code)]);
      await Promise.all([one.status('open'), two.status('open')]);
      await one.page.evaluate(() => { for (let i = 0; i < 40; i++) tell({ i }); });
      await host.got(40);
      await two.page.evaluate(text => tell({ text, name: 'Åsa' }), big);
      const got = await host.got(41), first = got[0][0], second = got[40][0];
      assert.deepEqual(got.slice(0, 40), Array.from({ length: 40 }, (_, i) => [first, { i }]), 'all there, and in order');
      assert.deepEqual(got[40], [second, { text: big, name: 'Åsa' }]);
      assert.notEqual(first, second);
      await host.page.evaluate(([first, second, text]) => { tell(first, { text }); tell(second, { a: 1 }); tell(first, { b: 2 }); }, [first, second, big]);
      assert.deepEqual([await one.got(2), await two.got(1)], [[{ text: big }, { b: 2 }], [{ a: 1 }]]);

      await two.page.evaluate(() => link.close());
      await until('the host to notice', async () => (await host.seen()).left.length);
      await sleep(TIMES.quiet + 300);
      const seen = await host.seen();
      assert.deepEqual(seen.left, [second], 'once, and only that one');
      assert.deepEqual(seen.status, ['open']);
      assert.ok(seen.beats > 1);
      assert.deepEqual((await one.seen()).status, ['open']);
      assert.deepEqual((await two.seen()).status, ['open'], 'nothing after close()');
      await one.run('tell', { echo: 'still here' });            // by now the meeting point has been left behind
      assert.deepEqual((await one.got(3))[2], { heard: 'still here' });

      // The host hangs up on somebody who is still talking. The rest of it must not look like somebody new.
      await one.page.evaluate(() => { tell({ hangUp: true }); for (let i = 0; i < 5; i++) tell({ late: i }); });
      await until('the guest to notice', async () => (await one.seen()).status.includes('lost'));
      const { got: all, left } = await host.seen();
      assert.deepEqual([all.length, all.at(-1), left], [43, [first, { hangUp: true }], [second]]);
      await Promise.all([host, one, two].map(p => p.close()));
    });

    scene(way + ': there is no room with this code', [way], async code => {
      const guest = await open(at()), began = Date.now();
      await guest.run('join', code);
      await guest.status('failed');
      assert.match((await guest.seen()).errors.at(-1), /no open room with this code/);
      assert.deepEqual((await guest.seen()).keys, ['none']);
      assert.ok(Date.now() - began < 9000);
      await guest.close();
    });

    scene(way + ': a guest reloads the page', [way], async code => {
      const [host, guest] = await Promise.all([open(at()), open(at())]);
      await host.run('host', code);
      await host.status('open');
      await guest.run('join', code);
      await guest.status('open');
      await guest.run('tell', { hello: 1 });
      await host.got(1);
      await guest.page.reload();
      await until('the host to notice', async () => (await host.seen()).left.length, 3000);
      await guest.run('join', code);
      await guest.status('open');
      await guest.run('tell', { hello: 2 });
      assert.deepEqual(await host.got(2), [[0, { hello: 1 }], [1, { hello: 2 }]]);
      await Promise.all([host.close(), guest.close()]);
    });

    scene(way + ': the host reloads the page, and the guest finds the room again', [way], async code => {
      const [host, guest] = await Promise.all([open(at()), open(at())]);
      await host.run('host', code);
      await host.status('open');
      await guest.run('join', code);
      await guest.status('open');
      await guest.run('tell', { before: 1 });
      await host.got(1);
      await host.page.reload();
      await host.run('host', code);
      await host.status('open');
      await until('the guest to be back', async () => (await guest.seen()).status.join() === 'open,lost,open');
      await guest.run('tell', { after: 1 });
      const [[line]] = await host.got(1);
      await host.run('tell', line, { welcome: 'back' });
      assert.deepEqual(await guest.got(1), [{ welcome: 'back' }]);
      await Promise.all([host.close(), guest.close()]);
    });

    scene(way + ': a browser dies without a goodbye', [way], async code => {
      const [first, second] = await Promise.all([mortal(), mortal()]);
      const [host, one, two] = await Promise.all([open(at(), first.browser), open(at(), second.browser), open(at())]);
      await host.run('host', code);
      await host.status('open');
      await Promise.all([one.run('join', code), two.run('join', code)]);
      await Promise.all([one.status('open'), two.status('open')]);
      await one.run('tell', { one: 1 });
      await host.got(1);
      await second.kill();
      await until('the host to notice', async () => (await host.seen()).left.length === 1, 8000);
      await first.kill();
      await two.status('lost');
      await two.status('failed');
      assert.match((await two.seen()).errors.at(-1), /host cannot be reached/);
      await two.close();
    });

    scene(way + ': two rooms with the same code', [way], async code => {
      const [host, other, guest] = await Promise.all([open(at()), open(at()), open(at())]);
      await host.run('host', code);
      await host.status('open');
      await other.run('host', code);
      await other.status('failed');
      assert.match((await other.seen()).errors.at(-1), /else is using this room code/);
      await guest.run('join', code);
      await guest.status('open');
      await guest.run('tell', { a: 1 });
      await host.got(1);
      assert.deepEqual((await host.seen()).status, ['open']);
      await Promise.all([host, other, guest].map(p => p.close()));
    });
  }

  scene('relay: answers are cut off now and then, and nobody notices', ['relay'], async code => {
    // A server of its own, because this cuts everybody off.
    const own = await serve(bare(create(SHORT))), [host, guest] = await Promise.all([open(own), open(own)]);
    await host.run('host', code);
    await host.status('open');
    await guest.run('join', code);
    await guest.status('open');
    for (let i = 0; i < 12; i++) {
      await guest.run('tell', { echo: i });
      if (i % 3 === 1) own.closeAllConnections();
      await sleep(60);
    }
    assert.deepEqual((await guest.got(12)).map(m => m.heard), Array.from({ length: 12 }, (_, i) => i));
    assert.deepEqual((await host.got(12)).map(([, m]) => m.echo), Array.from({ length: 12 }, (_, i) => i));
    assert.deepEqual([(await guest.seen()).status, (await host.seen()).status], [['open'], ['open']]);
    await Promise.all([host.close(), guest.close()]);
  });

  scene('relay: the host reloads just after a guest has come in', ['relay'], async code => {
    const [host, guest] = await Promise.all([open(relay), open(relay)]);
    await host.run('host', code);
    await host.status('open');
    await guest.run('join', code);
    await guest.status('open');
    await host.page.reload();                                 // while the guest's other way is only about to start
    await sleep(1500);
    await host.run('host', code);
    await until('the guest to be back', async () => (await guest.seen()).status.join() === 'open,lost,open');
    await guest.run('tell', { echo: 1 });
    await guest.got(1);
    await Promise.all([host.close(), guest.close()]);
  });

  scene('relay: the same host in two tabs', ['relay'], async code => {
    const first = await open(relay), second = await first.context.newPage();
    await first.run('host', code);
    await first.status('open');
    await second.goto(relay.url);
    await second.evaluate(([name, key, code]) => { sessionStorage.setItem(name, key); window.host(code); },
      ['island-traders-key', await first.page.evaluate(() => sessionStorage.getItem('island-traders-key')), code]);
    await first.status('failed');
    assert.deepEqual((await first.seen()).keys, ['moved']);
    await until('the second one to be open', () => second.evaluate(() => seen.status.join() === 'open'));
    await first.close();
  });

  scene('relay: the server restarts, and has forgotten every room', ['relay'], async code => {
    const port = await freePort();
    const start = async () => {
      const server = bare(create(SHORT));
      await new Promise(done => server.listen(port, '127.0.0.1', done));
      servers.push(server);
      return Object.assign(server, { url: `http://127.0.0.1:${port}/` });
    };
    const server = await start(), [host, guest] = await Promise.all([open(server), open(server)]);
    for (const { page } of [host, guest]) await page.evaluate(() => { IT.Net.broker = { host: '127.0.0.1', port: 9, secure: false }; });   // no way around it
    await host.run('host', code);
    await host.status('open');
    await guest.run('join', code);
    await guest.status('open');
    server.close();
    server.closeAllConnections();
    await Promise.all([host.status('lost'), guest.status('lost')]);
    await start();
    await Promise.all([host.status('open'), guest.status('open')]);
    await guest.run('tell', { echo: 'again' });
    assert.deepEqual(await guest.got(1), [{ heard: 'again' }]);
    for (const p of [host, guest]) assert.equal((await p.seen()).status.join(), 'open,lost,open');
    await Promise.all([host.close(), guest.close()]);
  });

  scene('a proxy holds the answers of our server back, so they meet directly', ['direct'], async code => {
    const stuck = bare(create(SHORT)).prependListener('request', (req, res) => { if (/listen$/.test(req.url)) res.write = () => true; });
    const server = await serve(stuck), [host, guest] = await Promise.all([open(server), open(server)]);
    await host.run('host', code);
    await host.status('open');
    await guest.run('join', code);
    await guest.status('open');
    await guest.run('tell', { echo: 'hello' });
    assert.deepEqual(await guest.got(1), [{ heard: 'hello' }]);
    await sleep(TIMES.quiet + 300);                           // by now both have given up on the server
    for (const p of [host, guest]) assert.deepEqual((await p.seen()).status, ['open']);
    await Promise.all([host.close(), guest.close()]);
  });

  /* PeerJS does that now and then, when the computer is busy. It used to cut the line soon afterwards. */
  scene('direct: PeerJS says twice that a line is open', ['direct'], async code => {
    const [host, guest] = await Promise.all([open(folder), open(folder)]);
    await host.page.evaluate(() => {
      const { emit } = peerjs.Peer.prototype;
      peerjs.Peer.prototype.emit = function (what, conn) {
        emit.apply(this, arguments);
        if (what === 'connection') conn.once('open', () => conn.emit('open'));
      };
    });
    await host.run('host', code);
    await host.status('open');
    await guest.run('join', code);
    await guest.status('open');
    await sleep(TIMES.quiet + 3 * TIMES.beat);
    assert.deepEqual([(await guest.seen()).status, (await host.seen()).left], [['open'], []]);
    await guest.run('tell', { echo: 'still here' });
    assert.deepEqual(await guest.got(1), [{ heard: 'still here' }]);
    await Promise.all([host.close(), guest.close()]);
  });

  /* Chromium stumbles now and then, and the other side never hears about it. The guest used to be told that
   * there is no such room. A slow answer is different: then there is more than one in the end. */
  for (const [what, who, step, late] of [
    ['the browser of the host stumbles over a knock', 'host', 'setLocalDescription'],
    ['the browser of the guest stumbles while it knocks', 'guest', 'setLocalDescription'],
    ['the host is slow to answer', 'host', 'setRemoteDescription', TIMES.dial / 2]
  ]) {
    scene('direct: ' + what, ['direct'], async code => {
      const [host, guest] = await Promise.all([open(folder), open(folder)]);
      await (who === 'host' ? host : guest).page.evaluate(([step, late]) => {
        const real = RTCPeerConnection.prototype[step];
        RTCPeerConnection.prototype[step] = function (...args) {
          if (late) return new Promise(done => setTimeout(done, late)).then(() => real.apply(this, args));
          RTCPeerConnection.prototype[step] = real;
          return Promise.reject(new Error('Fingerprint provided but no identity available.'));
        };
      }, [step, late]);
      await host.run('host', code);
      await host.status('open');
      await guest.run('join', code);
      await guest.status('open', 'failed');
      for (let i = 0; i < 3; i++) { await guest.run('tell', { echo: i }); await sleep(TIMES.quiet / 2); }
      assert.deepEqual((await guest.got(3)).map(m => m.heard), [0, 1, 2]);
      assert.deepEqual((await guest.seen()).status, ['open'], 'once, and for good');
      assert.equal(new Set((await host.got(3)).map(([line]) => line)).size, 1, 'all on one line');
      await host.page.evaluate(() => link.close());           // but the page stays open
      await guest.status('lost');
      await Promise.all([host.close(), guest.close()]);
    });
  }

  scene('relay: a guest is offline for a while', ['relay'], async code => {
    const [host, guest] = await Promise.all([open(relay), open(relay)]);
    await host.run('host', code);
    await host.status('open');
    await guest.run('join', code);
    await guest.status('open');
    await guest.run('tell', { a: 1 });
    await host.got(1);
    await guest.context.setOffline(true);
    await guest.status('lost');
    await until('the host to notice', async () => (await host.seen()).left.length === 1, 5000);
    await guest.context.setOffline(false);
    await guest.status('open');
    await guest.run('tell', { b: 1 });
    await host.got(2);
    await Promise.all([host.close(), guest.close()]);
  });

  scene('offline from the start', ['offline'], async code => {
    const [host, guest] = await Promise.all([open(relay), open(relay)]);
    await Promise.all([host.context.setOffline(true), guest.context.setOffline(true)]);
    await host.run('host', code);
    await guest.run('join', code);
    await Promise.all([host.status('failed'), guest.status('failed')]);
    for (const p of [host, guest]) assert.match((await p.seen()).errors.at(-1), /seem to be offline/);
    await Promise.all([host.close(), guest.close()]);
  });

  /* A preview inside another page, for instance. Nobody should have to wait there, or check their Wi-Fi. */
  scene('a page that may not connect to others says so at once', [], async code => {
    for (const rule of ["connect-src 'self'", "connect-src 'none'"]) {
      const strict = await serve(bareFolder().prependListener('request', (req, res) => res.setHeader('Content-Security-Policy', rule)));
      const [host, guest] = await Promise.all([open(strict), open(strict)]), began = Date.now();
      await Promise.all([host.run('host', code), guest.run('join', code)]);
      await Promise.all([host.status('failed'), guest.status('failed')]);
      assert.ok(Date.now() - began < TIMES.dial - 500, rule);
      for (const p of [host, guest]) assert.deepEqual((await p.seen()).keys, ['walled'], rule);
      await Promise.all([host.close(), guest.close()]);
    }
  });

  scene('mixed: the host comes from our server, a guest from a folder on the web', ['direct'], async code => {
    const [host, near, far] = await Promise.all([open(relay), open(relay), open(folder)]);
    await host.run('host', code);
    await host.status('open');
    await sleep(500);                                         // the meeting point takes a moment longer than the relay
    await Promise.all([near.run('join', code), far.run('join', code)]);
    await Promise.all([near.status('open'), far.status('open')]);
    await near.run('tell', { echo: 'near' });
    await far.run('tell', { echo: 'far' });
    assert.deepEqual([await near.got(1), await far.got(1)], [[{ heard: 'near' }], [{ heard: 'far' }]]);
    assert.deepEqual((await host.seen()).left, []);
    await Promise.all([host, near, far].map(p => p.close()));
  });

  scene('mixed: the host comes from a folder on the web, a guest from our server', ['direct'], async code => {
    const [host, guest] = await Promise.all([open(folder), open(relay)]);
    await host.run('host', code);
    await host.status('open');
    await guest.run('join', code);
    await guest.status('open');
    await guest.run('tell', { echo: 'hello' });
    assert.deepEqual(await guest.got(1), [{ heard: 'hello' }]);
    await Promise.all([host.close(), guest.close()]);
  });

  scene('codes', [], async () => {
    const { page, close } = await open(folder);
    const { codes, clean } = await page.evaluate(() => ({
      codes: Array.from({ length: 400 }, () => IT.Net.makeCode()),
      clean: ['k7m2q', ' K7M 2Q ', 'k7m-2q', 'https://example.org/game/#join-K7M2Q', 'Join me: http://localhost:3000/#join-k7m2q !', 'Code: K7M2Q', 'K7MZQ', '', 'K7M2', 'hello', null, 'K7M2QX'].map(IT.Net.cleanCode)
    }));
    assert.ok(codes.every(c => /^[CDFGHJKMNPQRTVWXY2-9]{5}$/.test(c)));
    assert.ok(new Set(codes).size > 395);
    assert.deepEqual(clean, ['K7M2Q', 'K7M2Q', 'K7M2Q', 'K7M2Q', 'K7M2Q', 'K7M2Q', 'K7M2Q', '', '', '', '', '']);
    await close();
  });

  it('no page reported an error', () => assert.deepEqual(problems, []));
});
