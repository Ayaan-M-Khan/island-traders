const { launch, open, IT } = require('./page.js');
const { create } = require('../../server.js');
const sleep = ms => new Promise(d => setTimeout(d, ms));
const P = { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true }, L = { ...P, viewport: { width: 844, height: 390 } };
const probes = {
  async port(b) {
    const g = await open(b, { ...P, settings: { map: 'custom', tiles: 61, players: 7 } });
    await g.page.evaluate(() => {
      window.asked = []; const { coast } = IT.Board.topoOf(IT.game.state);
      IT.game.state.ports = [{ edge: coast[0], kind: 'any' }, { edge: coast[9], kind: 'ore' }]; IT.game.state.wrecks = [{ edge: coast[20], give: { res: 'ore', n: 1 }, get: { res: 'clay', n: 1 }, done: [] }];
      IT.PortArt.layer = (state, topo) => ['port', 'wreck'].map(kind => state[kind + 's'].map(({ edge }, i) => { const a = topo.vertices[topo.edges[edge].a], b = topo.vertices[topo.edges[edge].b], x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        return `<g class="${kind}" role="button" aria-label="${kind} ${i}" data-${kind}="${i}" transform="translate(${x + x * .1} ${y + y * .1})"><circle r="26" fill="#fff"/></g>`; })).flat();
      IT.PortArt.inspect = (kind, i) => window.asked.push([kind, i]); IT.UI.newBoard();
      window.ev = []; for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'click', 'touchstart', 'touchend', 'mousedown']) addEventListener(t, e => ev.push([t, e.pointerType, e.pointerId, e.clientX, e.clientY, Math.round(e.timeStamp), e.target.outerHTML.slice(0, 50), document.elementFromPoint(e.clientX || 0, e.clientY || 0)?.outerHTML.slice(0, 50), document.querySelector('.is-moving') ? 'moving' : ''].join(' | ')), true);
    });
    const at = await g.page.evaluate(() => { const r = document.querySelector('[data-port="1"]').getBoundingClientRect(), t = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; return { ...t, w: r.width, h: r.height, top: document.elementFromPoint(t.x, t.y).outerHTML.slice(0, 200), html: document.querySelector('[data-port="1"]').outerHTML }; });
    console.log(at); await g.page.touchscreen.tap(at.x, at.y);
    console.log(await g.page.evaluate(() => [JSON.stringify(asked), ...ev].join('\n')), await g.page.isVisible('.aim'));
    await g.close();
  },
  async bring(b) {
    const g = await open(b, L), w = await g.page.context().newCDPSession(g.page);
    const v = IT.Board.topo.vertices[0];
    for (let i = 0; i < 2; i++) await g.press('zoom:in');
    const spot = () => g.page.evaluate(({ x, y }) => { const m = document.querySelector('#board-map').getScreenCTM(), r = document.querySelector('.board-panel').getBoundingClientRect(); return [m.a * x + m.e, m.d * y + m.f, m.a, r.left, r.right, r.top, r.bottom, document.querySelector('#board-map').getAttribute('viewBox')]; }, { x: v.x, y: v.y });
    for (const [dx, dy] of [[90, 0], [0, 90], [0, 90], [0, 5], [5, 0], [0, 20], [20, 20]]) {
      const pts = Math.hypot(dx, dy) < 14 ? [-25, 25] : [0], c = { x: 420, y: 180 }, at = f => pts.map((p, id) => ({ id, x: c.x + p + dx * f, y: c.y + dy * f }));
      const before = await spot();
      await w.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
      for (let i = 1; i <= 10; i++) await w.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 10) });
      await w.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(100); console.log(dx, dy, String(before), '->', String(await spot()));
    }
    await g.close();
  },
  async flick(b) {
    const g = await open(b, { ...P, reducedMotion: 'no-preference' }), w = await g.page.context().newCDPSession(g.page);
    for (let i = 0; i < 2; i++) await g.press('zoom:in');
    await sleep(900);
    await g.page.evaluate(() => { window.ev = []; for (const t of ['pointerdown', 'pointerup', 'pointermove', 'click']) addEventListener(t, e => ev.push([t, e.pointerType, e.clientX, Math.round(e.timeStamp), document.querySelector('.is-moving') ? 'moving' : 'still', getComputedStyle(document.querySelector('#board-map')).transform].join(' | ')), true); });
    for (let n = 0; n < 2; n++) {
      await w.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 270, y: 300 }] });
      for (let i = 1; i <= 6; i++) await Promise.all([w.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 270 - i * 20, y: 300 }] }), sleep(16)]);
      await w.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      if (!n) await sleep(1500);
    }
    await g.page.touchscreen.tap(200, 300);
    await sleep(600);
    console.log((await g.page.evaluate(() => ev)).join('\n'), await g.page.isVisible('.aim'));
    await g.close();
  },
  async offline(b) {
    const s = create({ beat: 400, quiet: 2400, away: 6000 }); await new Promise(d => s.listen(0, '127.0.0.1', d));
    for (const role of ['host', 'join']) {
      const c = await b.newContext(), p = await c.newPage();
      await p.goto(`http://127.0.0.1:${s.address().port}/`);
      await c.setOffline(true);
      await p.evaluate(role => { window.log = []; const t = Date.now(), L = (...a) => log.push(Date.now() - t + ' ' + a.join(' ')); IT.Net.broker = { host: '127.0.0.1', port: 9, secure: false };
        addEventListener('unhandledrejection', e => L('REJ', e.reason)); const f = fetch; window.fetch = (...a) => { L('fetch', a[0]); return f(...a).then(r => (L('ok', r.status), r), e => { L('no', e); throw e; }); };
        Object.assign(IT.Net.times, { beat: 400, quiet: 2400, dial: 3000, knock: 700, prove: 500, open: 5000, search: 10000 }); L('online', navigator.onLine, typeof RTCPeerConnection);
        const on = { code: 'K7M2Q', onStatus: (...a) => L('status', ...a), onMessage() {}, onLeave() {} }; IT.Net[role](on); }, role);
      await sleep(16000);
      console.log(role, (await p.evaluate(() => log)).join('\n')); await c.close();
    }
  },
  async crowd(b) {
    const s = create({ beat: 400, quiet: 6000, away: 20000, joins: 1000 }); await new Promise(d => s.listen(0, '127.0.0.1', d));
    const ps = []; for (let i = 0; i < 3; i++) { const c = await b.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' }), p = await c.newPage(); p.on('pageerror', e => console.log(i, 'ERR', e.message)); await p.goto(`http://127.0.0.1:${s.address().port}/`);
      await p.evaluate(() => { const st = setTimeout; window.setTimeout = (r, ms, ...a) => st(r, ms < 1600 ? ms * .05 : ms, ...a); IT.Net.times.beat = 400; IT.Net.times.quiet = 6000; localStorage.setItem('island-traders-settings', '{"pace":"fast","sound":false}'); IT.game.setSetting('pace', 'fast'); window.opacity = document.documentElement.style.opacity = 0;
        window.stat = { t0: Date.now(), status: [] }; setInterval(() => { const r = IT.Room.info(); const now = r && r.status + r.error; if (now && now !== stat.status.at(-1)) stat.status.push(now); }, 10); }); ps.push(p); }
    await ps[0].evaluate(() => { IT.Room.open('Ayla'); IT.Room.set('board', 'charted'); }); await ps[0].waitForFunction(() => IT.Room.info().status === 'lobby');
    const code = await ps[0].evaluate(() => IT.Room.info().code);
    for (const p of ps.slice(1)) { await p.evaluate(code => IT.Room.join(code, 'B' + Math.random().toString(36).slice(2, 5)), code); await p.waitForFunction(() => IT.Room.info().status === 'lobby'); }
    for (const p of ps) await p.evaluate(() => { window.pilot = setInterval(() => { const { state, seat } = IT.game; if (!state.online || IT.Room.info().pending || !IT.State.waitingOn(state).includes(seat)) return; IT.game.act(IT.AI.next(state, seat)); }, 5); });
    await ps[0].evaluate(() => IT.Room.start());
    for (let i = 0; i < 24; i++) { await sleep(5000); const now = await Promise.all(ps.map(p => p.evaluate(() => [IT.game.state.turn, IT.game.state.phase, IT.State.waitingOn(IT.game.state).join('+'), IT.game.state.log.length, IT.Room.info().pending, stat.status.length, stat.status.slice(-2).join('/')].join(' ')))); console.log(i * 5, now.join('  ||  ')); if (/over/.test(now[0])) break; }
  }
};
(async () => {
  const b = await launch();
  for (const [name, probe] of Object.entries(probes)) { console.log('=== ' + name); try { await probe(b); } catch (e) { console.log(e); } }
  process.exit();
})();
