/* sw.js: lets the game start without a network. The browser runs this "service worker" beside the page, and
 * asks it for the start page before it asks the network. src/device.js sets it up.
 *
 * It keeps whole copies of the game, each in a cache of its own with a number. Three rules:
 *
 *   1. A copy counts only when it is complete. If making one fails halfway, the one before it is still there.
 *   2. A page gets all of its files from one copy. The start page in a copy asks for "src/main.js?copy=7", so
 *      files of two versions never come together, whatever happens in the meantime.
 *   3. A start does not wait for the network. It gets the newest copy, and then every file is compared with the
 *      one on the server. If anything has changed, a new copy is made, and the next start gets that.
 *
 * There is no version number and no list of files to look after: index.html says what belongs to the game.
 *
 * Only start pages and addresses with ?copy= are answered here. Everything else goes straight to the network as
 * if this file did not exist, above all the rooms of server.js.
 *
 * THE WAY OUT. If this ever does harm, set OFF to true and publish the file. Every browser looks for a new sw.js
 * at each start. It then deletes the copies, and there is no service worker any more.
 */
'use strict';

const OFF = false;

const HOME = registration.scope;                        // the folder of the game, which is also the address of the start page
const NAME = `island-traders ${new URL(HOME).pathname} `;      // in front of the number. Other games may live on the same host
const MARK = HOME + '?complete';                        // the last thing that goes into a copy
const START = HOME + '?start';                          // the start page, with the number in every address

/* Whoever works on the game wants to see every change at once. */
const WORKSHOP = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

const SETTLE = WORKSHOP ? 0 : 1500;                     // milliseconds between two looks at a site that has changed
const PATIENCE = 5000;                                  // a start waits this long for a copy that is nearly there
const SLOW = 60000;                                     // one file may take this long

const sleep = ms => new Promise(done => setTimeout(done, ms));

/* ---- The copies ------------------------------------------------------------------------------------ */

/* All of them, the newest first, as { number, name }. */
async function copies() {
  const names = (await caches.keys()).filter(name => name.startsWith(NAME));
  return names.map(name => ({ name, number: +name.slice(NAME.length) })).sort((a, b) => b.number - a.number);
}

/* The newest one that is complete. `begun` says that there is a newer one which is not. */
async function newest() {
  let begun = false;
  for (const { name, number } of await copies()) {
    const cache = await caches.open(name), mark = await cache.match(MARK);
    if (mark) return { number, cache, files: await mark.json(), begun };
    begun = true;
  }
  return null;
}

/* ---- Looking at the site --------------------------------------------------------------------------------- */

/* A file as it is on the server now. What the browser has kept is fine if the server says that it still is. */
async function get(url) {
  const answer = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(SLOW) });
  if (answer.ok && !answer.redirected) return answer;
  if (/\.(js|css)$|\/$/.test(new URL(url).pathname)) throw new Error(`${url}: ${answer.redirected ? 'moved' : answer.status}`);
  return null;                                          // the game can do without a picture
}

/* The start page and everything that it names, as a map from address to answer. */
async function look() {
  const page = await get(HOME), html = await page.clone().text();
  const names = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]+)"/g)].map(([, name]) => name);
  const files = [...new Set(names.map(name => new URL(name, HOME).href))].filter(url => url.startsWith(HOME));
  if (!files.some(url => url.endsWith('.js'))) throw new Error('This is not the game.');      // but a notice of the host, perhaps
  const answers = await Promise.all(files.map(get));
  return new Map([[HOME, page], ...files.map((url, i) => [url, answers[i]])].filter(([, answer]) => answer));
}

/* Two files are the same if they have the same mark from the server, or the same content. GitHub Pages
 * gives every file a new mark whenever anything is published. */
async function same(a, b) {
  const tag = a.headers.get('ETag');
  if (tag && tag === b.headers.get('ETag')) return true;
  const [x, y] = await Promise.all([a, b].map(async answer => new Uint8Array(await answer.clone().arrayBuffer())));
  return x.length === y.length && x.every((byte, i) => byte === y[i]);
}
async function allSame(a, b) {
  if (a.size !== b.size) return false;
  const checks = await Promise.all([...a].map(([url, answer]) => answer && b.has(url) && same(answer, b.get(url))));
  return checks.every(Boolean);
}

/* ---- Making a new copy --------------------------------------------------------------------------------------- */

let busy = null;                                        // one at a time
function update() {
  busy = busy || renew().finally(() => { busy = null; });
  return busy;
}

async function renew() {
  const old = await newest();
  let site = await look();
  if (old) {
    const kept = new Map(await Promise.all(old.files.map(async url => [url, await old.cache.match(url)])));
    if (await allSame(kept, site)) return clear(({ number }) => number > old.number);       // what somebody began is not needed
  }
  // The beginning of a new copy. Should we be stopped here, the next start knows that there is something to wait for.
  const number = 1 + Math.max(0, ...(await copies()).map(copy => copy.number)), name = NAME + number, cache = await caches.open(name);
  try {
    // Somebody may be putting a new version there at this moment, file by file. So look until nothing changes.
    for (let looks = 1; ; looks++) {
      await sleep(SETTLE);
      const again = await look();
      if (await allSame(site, again)) break;
      if (looks === 5) throw new Error('The site keeps changing.');
      site = again;
    }
    await fill(cache, number, site);
  } catch (e) {
    // Without a network the rest can be had later. If the site is broken, there is nothing to wait for.
    if (!['TypeError', 'TimeoutError', 'AbortError'].includes(e.name)) await caches.delete(name);
    throw e;
  }
  await clear(copy => copy.number < number && !(old && copy.number === old.number));
}

async function fill(cache, number, site) {
  const html = await site.get(HOME).clone().text(), headers = new Headers(site.get(HOME).headers);
  for (const name of ['Content-Encoding', 'Content-Length']) headers.delete(name);
  const start = html.replace(/(<(?:script|link)\b[^>]*?\s(?:src|href)=")([^"]+)(?=")/g,
    (all, before, name) => (site.has(new URL(name, HOME).href) ? `${before}${name}?copy=${number}` : all));
  await Promise.all([...site].map(([url, answer]) => cache.put(url, answer)));
  await cache.put(START, new Response(start, { headers }));
  await cache.put(MARK, new Response(JSON.stringify([...site.keys()])));
}

async function clear(which) {
  for (const copy of (await copies()).filter(which)) await caches.delete(copy.name);
}

/* Copies that no page can need any more. Another page may still be loading its files, so not while there is one. */
async function tidy(number) {
  if ((await clients.matchAll({ type: 'window', includeUncontrolled: true })).length < 2) await clear(copy => copy.number < number);
}

/* ---- Answering the page ------------------------------------------------------------------------------------------ */

async function start(event) {
  const check = update().catch(() => {});               // without a network there is nothing new
  let copy = null;
  try {
    copy = await newest();
    if (copy && navigator.onLine && (copy.begun || WORKSHOP)) {
      await Promise.race([check, sleep(PATIENCE)]);
      copy = await newest();
    }
    const page = copy && await copy.cache.match(START);
    if (page) return page;
  } catch (e) {
    /* Something is wrong with the storage. Then this is a page like any other. */
  } finally {
    event.waitUntil(check.then(() => copy && tidy(copy.number)));
  }
  return fetch(event.request);
}

async function file(request, number) {
  const cache = await caches.has(NAME + number) && await caches.open(NAME + number);
  return (cache && await cache.match(request, { ignoreSearch: true, ignoreVary: true })) || fetch(request);
}

addEventListener('fetch', event => {
  const { request } = event, { origin, pathname, searchParams } = new URL(request.url);
  if (OFF || request.method !== 'GET' || !(origin + pathname).startsWith(HOME)) return;
  if (request.mode === 'navigate') {
    if (['', 'index.html'].includes((origin + pathname).slice(HOME.length))) event.respondWith(start(event));
  } else if (searchParams.has('copy')) event.respondWith(file(request, searchParams.get('copy')));
});

/* ---- Coming and going ------------------------------------------------------------------------------------------------ */

addEventListener('install', event => {
  skipWaiting();                                        // all versions of this file can use the same copies
  // The first visit: no copy, no service worker. The next visit tries again. Later on the old copy will do.
  if (!OFF) event.waitUntil(update().catch(async e => { if (!await newest()) throw e; }));
});

addEventListener('activate', event => {
  if (OFF) event.waitUntil(clear(() => true).then(() => registration.unregister()));
});
