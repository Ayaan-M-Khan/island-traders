/* table.js: the rooms whose games run here, in the server, and not in the browser of a player.
 *
 * It is the same game as in the page: the rules, the computer players, the clocks and the host's side of src/room.js.
 * The scripts of src/ are loaded into a `vm` context that has no door to Node. What a room has for itself (main.js,
 * clock.js, room.js) is loaded once per room, the rest once for all. A table has no screen, so the parts of the page
 * that draw and make sounds are replaced by parts that do nothing.
 *
 * Every browser is a guest here, also the one that opened the room. It gets what State.viewFor() leaves over for its
 * seat, and sends requests. server.js carries the messages, and knows a browser as a `line`.
 *
 * A room outlives the process in two ways, if it may:
 *   files   with a folder (DATA_DIR): one file per room, written beside the old one and then renamed
 *   seals   with a secret (ROOM_SECRET): every browser keeps a copy that only this server can open. AES-256-GCM
 * With neither of them, a restart ends all rooms, and the page says so.
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');

const SRC = path.join(__dirname, '..', 'src');
const SHARED = ['config', 'board', 'ports', 'gameState', 'migrate', 'stats', 'themes', 'rules', 'trading', 'cards', 'ai'];
const OWN = ['room', 'clock', 'main'];
/* The names that these scripts may use, beside the language itself. */
const WORLD = ['globalThis', 'window', 'document', 'location', 'history', 'navigator', 'localStorage', 'crypto', 'console', 'setTimeout', 'clearTimeout', 'setInterval', 'addEventListener'];
const ROOM = 'island-traders-room', CLOCK = 'island-traders-clock';      // where room.js and clock.js keep things
const DAY = 86400000;
const GAME = 3000;      // bytes. The file of a waiting room is smaller, and that of a game is larger
const FILE = /^([A-Z0-9]{5})\.json$/;

const nothing = () => {};

/* ---- The game without a page ---------------------------------------------------------------------- */

let scripts = null;                     // the ones of OWN, compiled
let library = null;                     // IT with everything that all rooms share
function loadScripts() {
  const context = vm.createContext(Object.create(null), { name: 'island-traders', codeGeneration: { strings: false, wasm: false } });
  const compile = name => {
    const filename = path.join(SRC, name + '.js');
    return vm.compileFunction(fs.readFileSync(filename, 'utf8'), WORLD, { filename, parsingContext: context });
  };
  const shared = { IT: {} };
  for (const name of SHARED) compile(name)(...WORLD.map(what => (what === 'globalThis' ? shared : undefined)));
  library = shared.IT;
  scripts = OWN.map(compile);
}

/* Storage like in a browser, but only in memory. */
function memory(kept = {}) {
  const all = new Map(Object.entries(kept));
  return { getItem: key => (all.has(key) ? all.get(key) : null), setItem: (key, value) => { all.set(key, String(value)); }, removeItem: key => { all.delete(key); } };
}

/* One game with a life of its own. `net` takes the place of IT.Net. Returns its IT, and a way to stop it. */
function begin({ net, kept, chance, report, moved }) {
  if (!scripts) loadScripts();
  const timers = new Set(), store = memory(kept), guard = run => () => { try { run(); } catch (e) { report(e); } };
  const world = {
    globalThis: { IT: Object.create(library) }, window: {}, localStorage: memory(), crypto: crypto.webcrypto, addEventListener: nothing, navigator: { onLine: true },
    document: { readyState: 'complete', hidden: false, addEventListener: nothing }, location: { protocol: 'table:', hash: '', href: '', pathname: '', search: '' }, history: {},
    console: { log: nothing, warn: nothing, error: (...words) => report(words.map(String).join(' ')) },
    setTimeout(run, ms) {
      const timer = setTimeout(() => { timers.delete(timer); guard(run)(); }, ms);
      timers.add(timer);
      return timer;
    },
    setInterval: nothing,      // only the clock that tells how long this screen has played
    clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); }
  };
  const { IT } = world.globalThis;
  IT.UI = { init: nothing, update: nothing, newBoard: nothing, toast: nothing };
  IT.Audio = { setEnabled: nothing, beginSession: nothing, play: nothing, unlock: nothing };
  IT.Dialogs = { open: nothing };
  IT.Themes = { ...library.Themes, apply: nothing };      // the colours are for eyes, and all rooms share the list of seats
  IT.History = { add: nothing };
  IT.Tutorial = { greet: nothing };
  IT.Device = { memory: () => store, isApp: () => false };
  IT.Net = net;
  // The seed of the dice has 31 bits, so from enough rolls somebody could work out all that follow. Not if it is a new one each time.
  IT.Rules = {
    ...library.Rules,
    perform(state, action) {
      if (chance) state.rng.seed = chance();
      const result = library.Rules.perform(state, action);
      if (result.ok) moved();
      return result;
    }
  };
  for (const script of scripts) script(...WORLD.map(what => world[what]));
  if (chance) IT.game.randomSeed = chance;
  return { IT, store, stop() { timers.forEach(clearTimeout); timers.clear(); } };
}

/* ---- Seals ------------------------------------------------------------------------------------------- */

/* A short secret could be guessed by trying, and then every snapshot would lie open. */
const SHORTEST = 16;
function sealer(secret) {
  if (!secret) return null;
  if (secret.length < SHORTEST) {
    console.warn(`ROOM_SECRET is too short. It needs at least ${SHORTEST} characters, so it is not used.`);
    return null;
  }
  const key = Buffer.from(crypto.hkdfSync('sha256', secret, 'island-traders', 'rooms', 32));
  return {
    close(code, text) {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(code));
      const inside = Buffer.concat([cipher.update(zlib.deflateRawSync(text)), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), inside]).toString('base64url');
    },
    /* The text, or null if it is not ours, is for another room, or has been touched. */
    open(code, seal) {
      try {
        const all = Buffer.from(seal, 'base64url'), cipher = crypto.createDecipheriv('aes-256-gcm', key, all.subarray(0, 12), { authTagLength: 16 });
        cipher.setAAD(Buffer.from(code)).setAuthTag(all.subarray(12, 28));
        return zlib.inflateRawSync(Buffer.concat([cipher.update(all.subarray(28)), cipher.final()])).toString();
      } catch (e) { return null; }
    }
  };
}

/* ---- Files -------------------------------------------------------------------------------------------- */

/* The folder, if something can be written there. */
function folder(dir) {
  if (!dir) return null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.probe-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
  } catch (e) {
    console.warn(`Rooms cannot be kept in DATA_DIR (${e.code || e.message}), so it is not used.`);
    return null;
  }
  const at = code => path.join(dir, code + '.json');
  return {
    read(code) { try { return fs.readFileSync(at(code), 'utf8'); } catch (e) { return null; } },
    async write(code, text) {
      const draft = at(code) + '.new';
      await fs.promises.writeFile(draft, text, { mode: 0o600 });
      await fs.promises.rename(draft, at(code));
    },
    writeNow(code, text) {
      const draft = at(code) + '.last';
      fs.writeFileSync(draft, text, { mode: 0o600 });
      fs.renameSync(draft, at(code));
    },
    remove(code) { fs.rmSync(at(code), { force: true }); },
    /* Drop what nobody has touched for so long, and the oldest of too many. Waiting rooms go before games. They have no
     * island in their file, so it is much smaller. */
    sweep(age, most) {
      const files = [];
      for (const name of fs.readdirSync(dir)) {
        if (!FILE.test(name)) continue;
        try { const { size, mtimeMs } = fs.statSync(path.join(dir, name)); files.push({ code: FILE.exec(name)[1], at: mtimeMs, game: size > GAME }); } catch (e) { /* gone already */ }
      }
      files.sort((a, b) => b.game - a.game || b.at - a.at).forEach(({ code, at }, i) => { if (i >= most || Date.now() - at > age) this.remove(code); });
    }
  };
}

/* ---- The tables ------------------------------------------------------------------------------------------ */

/* `tell(line, message)` sends something to a browser, and `hangUp(line)` ends its line. */
function openTables({ limit, tell, hangUp }) {
  const files = folder(limit.dir), seals = sealer(limit.secret), open = new Set();
  const chance = limit.chance === undefined ? () => crypto.randomInt(1, 2 ** 31 - 1) : limit.chance;
  let complained = false;

  /* A table for this code: a new one, or one that goes on with `kept`. Null if what was kept makes no sense. */
  function make(code, key, kept) {
    const said = kept && { [ROOM]: kept.room, ...(kept.clock && { [CLOCK]: kept.clock }) };
    const me = { code, key, number: kept ? kept.number : 0, from: kept ? kept.number : 0, at: kept ? kept.at : Date.now(), born: Date.now(), empty: Date.now(), untouched: false };
    let on = null, writing = false, again = false, sealing = null, closed = false;
    const lines = new Set(), report = e => console.error(`Room ${code}:`, e);
    const net = {
      SAY: {}, times: {}, makeCode: () => code, cleanCode: text => text,
      host(handlers) {
        on = handlers;
        on.onStatus('open', '');        // there is nothing that could be closed
        return { send: (line, data) => tell(line, { text: JSON.stringify(data) }), drop: hangUp, close: nothing };
      }
    };
    const game = begin({ net, kept: said, chance, report, moved: () => { me.untouched = false; } }), { IT, store } = game;
    if (kept && !IT.Room.isHost()) { game.stop(); return null; }
    IT.Room.keeps = !!(files || seals);
    if (!kept) IT.Room.serve(code);

    /* All that is needed to go on from here. */
    function snapshot() {
      IT.Clock.keep();
      return JSON.stringify({ code, key, number: me.number, at: me.at, room: store.getItem(ROOM), clock: store.getItem(CLOCK) });
    }
    /* room.js has kept something, as the page of a host does after every move. */
    const { setItem } = store;
    store.setItem = (name, value) => {
      setItem(name, value);
      if (name !== ROOM || closed) return;
      me.number++;
      me.at = Date.now();
      if (files) write();
      if (seals && !sealing) sealing = setTimeout(hand, limit.seal);
    };
    async function write() {
      if (writing) { again = true; return; }
      writing = true;
      do {
        again = false;
        await null;                     // several changes in this moment are one
        try { if (!closed) await files.write(code, snapshot()); } catch (e) { if (!complained) report(e); complained = true; }
      } while (again && !closed);
      writing = false;
    }
    /* Hand a sealed copy to everybody, or only to somebody who has just come in. */
    function hand(line) {
      if (!line) { clearTimeout(sealing); sealing = null; }
      if (!seals || !lines.size || !IT.Room.begun()) return;
      const message = { text: JSON.stringify({ t: 'seal', data: seals.close(code, snapshot()) }) };
      for (const one of line ? [line] : lines) tell(one, message);
    }

    Object.assign(me, {
      IT, lines,
      came(line) { lines.add(line); me.empty = 0; },
      hear(line, text) {
        if (closed) return;
        // Nothing that the page says is nearly as long. Whoever sends such a thing does not use the page.
        if (text.length > limit.word) return hangUp(line);
        let data = null;
        try { data = JSON.parse(text); } catch (e) { return; }
        const was = me.number;
        try { on.onMessage(line, data); } catch (e) { report(e); }
        if (me.number !== was && data && data.t !== 'hello') me.untouched = false;
        if (data && data.t === 'hello') hand(line);
      },
      left(line) {
        if (!lines.delete(line)) return;
        if (!lines.size) me.empty = Date.now();
        if (!closed) try { on.onLeave(line); } catch (e) { report(e); }
      },
      /* Everything must be safe when this returns. */
      flush() {
        if (closed) return;
        if (files && IT.Room.begun()) try { files.writeNow(code, snapshot()); } catch (e) { report(e); }
        hand();
      },
      stop() { closed = true; clearTimeout(sealing); game.stop(); open.delete(me); }
    });
    open.add(me);
    return me;
  }

  function read(code, text) {
    try {
      const kept = JSON.parse(text);
      return kept && kept.code === code && Number.isInteger(kept.number) && typeof kept.room === 'string' && Date.now() - kept.at < limit.days * DAY ? kept : null;
    } catch (e) { return null; }
  }
  const unseal = (code, seal) => (seals && typeof seal === 'string' && seal ? read(code, seals.open(code, seal)) : null);

  return {
    keeps: !!(files || seals), files: !!files, seals: !!seals, open,
    make: (code, key) => make(code, key),
    /* Is there a file for this code? */
    has: code => !!(files && read(code, files.read(code))),
    /* A room that is not in memory: from its file, or from the copy that somebody has brought. */
    find(code, seal) {
      const filed = files && read(code, files.read(code)), brought = unseal(code, seal);
      const kept = filed && brought && brought.number > filed.number ? brought : filed || brought, table = kept && make(code, kept.key, kept);
      if (table) table.untouched = kept === brought;
      return table || null;
    },
    /* The first to come back after a restart may have brought an older copy than the next one. As long as nothing has happened
     * since, the newer one counts. A room that goes on is never replaced. Returns the better table, or null. */
    better(table, seal) {
      const brought = table.untouched && unseal(table.code, seal);
      if (!brought || brought.number <= table.from) return null;
      const next = make(table.code, brought.key, brought);
      if (next) next.untouched = true;
      return next;
    },
    sweep() { if (files) try { files.sweep(limit.days * DAY, limit.files); } catch (e) { if (!complained) console.error(e); complained = true; } },
    flush() { for (const table of open) table.flush(); },
    close() { for (const table of [...open]) { table.flush(); table.stop(); } }
  };
}

module.exports = { openTables, SHORTEST };
