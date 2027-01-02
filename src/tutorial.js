/* tutorial.js: learning the game by playing it. IT.Tutorial.start() opens it from the start menu and the More sheet.
 *
 * It is a real game on the real screen: the charted island, one rival and the same rules. Three things are prepared, and the player
 * is told so: the first landing has been made, both have some cards, and the dice fall as the lesson needs them. The
 * goal is 4 points, so that it ends with a victory of one's own.
 *
 * The game has `lesson: true` in its state. main.js lays the player's own game aside for it and saves nothing until it
 * is back, see lesson() and endLesson() there. While a lesson runs, the rest of the page asks here:
 *
 *   why(command)     ui.js: a button that is not part of this step is grey, and says why
 *   narrow(places)   ui.js: only the places that this step needs glow on the map
 *   objection(move)  main.js: the same for a move, whoever sends it
 *   rival(state)     main.js: what the other player does
 *   look()           ui.js, before it draws: has the player done the step? Then the next one begins
 *
 * STEPS says what there is to do and how one sees that it is done. The card with the words ("coach") lies on the map where it covers
 * neither the place nor the button in question. A dialog makes everything else on the page inert, so there the card moves into the dialog.
 */
(function (IT) {
  'use strict';

  const S = IT.State, Rules = IT.Rules;
  const ME = 0, MAKO = 1, GOAL = 4;

  /* ---- 1. The game ------------------------------------------------------------------------------------ */

  /* Places on the charted island, as numbers of its geometry. The second outpost earns sheep, and two paths away waits the port
   * that wants them. */
  const HOME = 20, TURN = 13, HARBOR = 12;
  const LANDING = [{ vertex: 14, to: 15 }, { vertex: 42, to: 47 }, { vertex: 33, to: 37 }];      // you, Mako, Mako
  const DICE = { first: [1, 3], mako: [3, 5], seven: [3, 4] };
  /* Together with what the second outpost and the first roll bring, this pays for everything up to the haven, except for one
   * ore from the market and one from Mako. */
  const CARDS = { [ME]: { timber: 1, clay: 1, grain: 3, sheep: 1, ore: 1 }, [MAKO]: { ore: 2 } };

  const pathOf = (state, a, b) => IT.Board.topoOf(state).edges.find(e => e.a === Math.min(a, b) && e.b === Math.max(a, b)).id;

  function create() {
    const settings = { ...IT.DEFAULT_SETTINGS, players: 2, map: 'standard', board: 'charted', offers: false, pace: 'normal' };
    const state = S.create(settings, 1, 1);
    state.lesson = true;
    state.settings.goal = state.limits.goal = GOAL;      // everything else there is as much of as usual
    for (const { vertex, to } of LANDING) {
      const player = state.current;
      Rules.perform(state, { type: 'setupOutpost', player, vertex });
      Rules.perform(state, { type: 'setupRoad', player, edge: pathOf(state, vertex, to) });
    }
    for (const p of state.players) for (const r of IT.RESOURCES) {
      state.supply[r] += p.hand[r] - (CARDS[p.id][r] || 0);
      p.hand[r] = CARDS[p.id][r] || 0;
    }
    return state;
  }

  /* The next roll shows these numbers. The dice are the usual ones, only their seed is chosen. */
  function load(state, [a, b]) {
    for (let seed = 1; ; seed++) {
      const rng = { seed }, die = () => 1 + Math.floor(IT.Board.nextRandom(rng) * 6);
      if (die() === a && die() === b) { state.rng.seed = seed; return; }
    }
  }

  /* Mako rolls and passes the dice on. His cards are needed later. */
  function rival(state) {
    if (state.phase !== 'roll') return { type: 'endTurn', player: MAKO };
    load(state, DICE.mako);
    return { type: 'roll', player: MAKO };
  }

  /* ---- 2. The steps ------------------------------------------------------------------------------------- */

  const game = () => IT.game.state, hand = () => game().players[ME].hand;
  const built = type => vertex => s => !!s.buildings[vertex] && s.buildings[vertex].player === ME && s.buildings[vertex].type === type;
  const outpost = built('outpost');
  const road = (a, b) => s => s.roads[pathOf(s, a, b)] === ME;
  /* The tiles beside Mako and not beside you. */
  const besideMako = s => IT.Board.topoOf(s).hexes.map(h => h.id).filter(h => {
    const owners = IT.Board.topoOf(s).hexes[h].vertices.map(v => s.buildings[v] && s.buildings[v].player);
    return h !== s.raider && owners.includes(MAKO) && !owners.includes(ME);
  });
  const placing = () => document.querySelector('#board-map .pick'), dialog = () => [...document.querySelectorAll('dialog[open]')].pop();
  const picked = name => { const input = document.querySelector(`dialog input[name="${name}"]:checked`); return input && input.value; };
  const touch = () => matchMedia('(hover: none)').matches;
  const press = () => (touch() ? 'Tap' : 'Click');
  const confirm = () => (touch() && IT.game.settings.confirm ? ' Then confirm it below the map.' : '');

  /* "Press Build Road." On a phone that button is in a sheet, behind a tab, and has other words. */
  const SHEET = { road: ['Build', 'Road'], outpost: ['Build', 'Outpost'], haven: ['Upgrade', 'Haven'] };
  function buy(command, label) {
    const [verb, name] = SHEET[command];
    if (dialog()) return `Press ${verb} beside ${name}.`;
    return find(`[data-do="${command}"]`, document.querySelector('.game-screen')) ? `Press ${label}.` : `Press Build, and then ${verb} beside ${name}.`;
  }

  /* title, text   the words, also as a function if they change along the way
   * do            the command that this step needs, and with it the only button that works
   * ids           the places that glow on the map. They are also what the card points at
   * point         what else to point at: a selector, or a function that returns one
   * move          the kind of move that is allowed, or a function that returns an objection to a move
   * done          has it happened?   next: without that, the words of the button that leads on
   * begin         runs when the step begins   art: a picture, by its name in portDialog.js */
  const STEPS = [
    {
      title: 'Learn by playing', next: 'Begin',
      text: `This is a small practice game against Mako, with the real rules. The cards and the dice are prepared, so it takes only a few minutes. Your own game is not touched, and you can leave at any time.`
    },
    {
      title: 'Place an outpost', ids: () => [HOME], move: 'setupOutpost', done: outpost(HOME),
      text: () => `Outposts stand on corners. Each of the three tiles around this one pays you whenever its number is rolled. ${press()} the glowing corner.${confirm()}`
    },
    {
      title: 'Add a road', ids: s => [pathOf(s, HOME, TURN)], move: 'setupRoad', done: road(HOME, TURN),
      text: () => `Every outpost at the start comes with a road. Roads lead to new corners. ${press()} the glowing path.${confirm()}`
    },
    {
      title: 'Roll the dice', do: 'roll', move: 'roll', begin: s => load(s, DICE.first), done: s => s.phase === 'main',
      text: 'The landing is over, and it is your turn. Every turn begins with a roll. Press Roll Dice.'
    },
    {
      title: 'You collect', next: 'Next', point: '.res-tray',
      text: 'You rolled a 4. Every tile with a 4 pays each outpost beside it, so your pasture brought you a sheep. Everybody collects on every roll. The more dots under a number, the more often it comes.'
    },
    {
      title: 'Build a road', do: 'road', ids: s => [pathOf(s, TURN, HARBOR)], move: 'buildRoad', done: road(TURN, HARBOR),
      text: () => (placing() ? `${press()} the glowing path. It carries on from your other road.${confirm()}` : 'Cards pay for buildings. A road costs 1 timber and 1 clay. ' + buy('road', 'Build Road'))
    },
    {
      title: 'Build an outpost', do: 'outpost', ids: () => [HARBOR], move: 'buildOutpost', done: outpost(HARBOR),
      text: () => (placing() ? `${press()} the glowing corner. It lies on the coast, beside a port.${confirm()}` : 'Your road has reached a new corner. An outpost there costs timber, clay, grain and sheep, one of each. ' + buy('outpost', 'Build Outpost'))
    },
    {
      title: 'This port is yours', next: 'Next', point: s => `.port[data-port="${harbor(s)}"]`, art: 'reach',
      begin: s => IT.Camera.seek([IT.Board.topoOf(s).vertices[HARBOR]]),
      text: 'A port belongs to whoever builds at one of its two corners. 2:1 means: give 2 sheep, take 1 card of your choice. Without a port the market wants 4.'
    },
    {
      title: 'Trade at the port', do: 'trade', point: () => (!dialog() ? null : picked('give') !== 'sheep' ? 'label:has(input[name="give"][value="sheep"])'
        : picked('take') !== 'ore' ? 'label:has(input[name="take"][value="ore"])' : 'dialog [data-do="market"]'),
      move: ({ type, give, get }) => (type !== 'marketTrade' ? 'The tutorial trades with the market.' : give !== 'sheep' || get !== 'ore' ? 'Give sheep and take ore this time. You will need the ore.' : null),
      done: s => s.players[ME].links > 0,
      text: () => (!dialog() ? 'You have sheep to spare and need ore. Press Trade.'
        : picked('give') !== 'sheep' ? 'Choose what you give: sheep, at your port rate of 2 for 1.'
          : picked('take') !== 'ore' ? 'You give 2 sheep, the rate of your port. Now choose what you take: ore.' : 'Press the button below to trade 2 sheep for 1 ore.')
    },
    {
      title: 'Your first trade link', next: 'Next', art: 'link', leave: () => { if (dialog()) IT.Dialogs.parts.dismiss(); },
      text: 'Your first market trade in a turn earns a trade link, and so does your first trade with each rival. With 3 links the market takes 3 for 1, even without a port. The most links, at least 5, are worth 2 points.'
    },
    {
      title: 'End your turn', do: 'end', move: 'endTurn', done: s => s.turn > 2 && s.current === ME,
      text: () => (game().current === ME ? 'That is all for this turn. Press End Turn, and Mako plays.' : 'Now Mako rolls, builds and trades. Any number may pay you too, so keep an eye on the dice.')
    },
    {
      title: 'Roll again', do: 'roll', move: 'roll', begin: s => load(s, DICE.seven), done: s => s.phase === 'raider',
      text: 'It is your turn again. Roll the dice.'
    },
    {
      title: 'A 7: the raider', ids: besideMako, move: 'moveRaider', done: s => s.phase === 'main',
      text: () => `A 7 pays nobody. Whoever rolls it moves the raider. It stops a tile from paying, and you take a card from a rival beside it. ${press()} a glowing tile next to Mako.${confirm()}`
    },
    {
      title: 'You took an ore', next: 'Next', point: '.res-tray',
      text: `That tile pays Mako nothing until the raider moves on. Take care with large hands: on a 7, everyone with more than ${IT.HAND_LIMIT} cards loses half.`
    },
    {
      title: 'Build a haven', do: 'haven', ids: () => [HARBOR], move: 'buildHaven', done: s => s.phase === 'over',
      text: () => (placing() ? `${press()} your outpost at the port. Up there it becomes a haven.${confirm()}` : 'You have 3 points and need 4. A haven is worth 2 instead of 1, and collects double. It costs 3 ore and 2 grain. ' + buy('haven', 'Upgrade Outpost'))
    },
    {
      title: 'You win!', next: 'Finish', leave: () => stop(true),
      text: `An outpost is worth 1 point and a haven 2. The longest road and the largest trading network bring 2 each, and some cards hide a point. In a usual game the first to ${IT.WIN_POINTS} on their own turn wins.`
    }
  ];
  /* For the haven any outpost would do, but only the one at the port is asked for. */
  const harbor = s => s.ports.findIndex(({ edge }) => { const { a, b } = IT.Board.topoOf(s).edges[edge]; return a === HARBOR || b === HARBOR; });

  /* ---- 3. What the rest of the page asks ----------------------------------------------------------------- */

  let at = -1;                          // the step, or -1
  let menu = false;                     // did it begin in the start menu?
  const step = () => STEPS[at], on = () => at >= 0 && !!game() && !!game().lesson;
  const LATER = 'Not in this step of the tutorial.', LEAVE = 'Leave the tutorial first.';

  function why(verb) {
    if (['new', 'restart', 'pause', 'online', 'menu', 'result'].includes(verb)) return LEAVE;
    if (!['roll', 'end', 'road', 'outpost', 'haven', 'card', 'trade', 'play'].includes(verb)) return null;
    return on() && step().do === verb ? null : LATER;
  }
  function narrow(places) {
    if (!places || !on() || !step().ids) return null;
    const wanted = step().ids(game()), ids = places.ids.filter(id => wanted.includes(id));
    return ids.length ? { ...places, ids } : null;
  }
  function objection(action) {
    if (action.player !== ME) return null;
    const { move, ids } = on() ? step() : {};
    if (typeof move === 'function') return move(action);
    const place = [action.vertex, action.edge, action.hex].find(id => id !== undefined);
    return move !== action.type || (ids && !ids(game()).includes(place)) ? LATER : null;
  }
  function look() {
    if (on() && step().done && step().done(game())) go(at + 1);
  }

  /* ---- 4. Beginning and leaving ---------------------------------------------------------------------------- */

  /* Why it cannot begin. null means go ahead. */
  const blocked = () => (IT.Room.info() || game().online ? 'Leave the room first. The tutorial is for one player.' : null);

  function start() {
    if (blocked()) return IT.UI.toast(blocked(), 'bad');
    menu = !!document.querySelector('dialog[open] .menu');
    at = 0;
    IT.game.lesson(create());
    draw();
    frame();
  }

  function stop(finished) {
    clear();
    IT.game.endLesson();
    // Somebody who has just come wants to choose a game now.
    if (menu) IT.Dialogs.open('menu'); else IT.UI.focusDashboard();
    if (finished !== true) IT.UI.toast('You can find the tutorial again in the menu', '', 'learn');
  }

  function clear() {
    at = -1;
    cancelAnimationFrame(next);
    for (const node of [coach, ring]) if (node) node.remove();
    mark(null);
    coach = ring = words = null;
  }

  function go(n) {
    at = n;
    if (step().begin) step().begin(game());
    moved = true;
  }
  function onward() {
    const { leave } = step(), last = at === STEPS.length - 1;
    if (leave) leave();
    if (last) return;
    go(at + 1);
    IT.UI.update([]);
  }

  /* ---- 5. The card, and what it points at ---------------------------------------------------------------------- */

  let coach = null, ring = null, marked = null, words = null;
  let next = 0, moved = false, corner = null, seen = null, settle = 0;

  function draw() {
    coach = document.createElement('section');
    coach.className = 'coach';
    coach.setAttribute('aria-label', 'Tutorial');
    coach.innerHTML = `<div class="coach-head"><p></p><i aria-hidden="true"><b></b></i><button class="btn quiet" type="button" data-coach-do="leave" aria-label="Leave the tutorial">Leave</button></div>
      <div class="coach-say" role="status"></div><button class="btn jungle coach-next" type="button" data-coach-do="next"></button>`;
    coach.addEventListener('click', e => {
      const button = e.target.closest('[data-coach-do]');
      if (!button) return;
      e.stopPropagation();
      if (button.dataset.coachDo === 'leave') stop(); else onward();
    });
    ring = document.createElement('div');
    ring.className = 'coach-ring';
    ring.setAttribute('aria-hidden', 'true');
    document.body.append(ring, coach);
    moved = true;
  }

  const shown = node => !!node && node.getClientRects().length > 0;
  const find = (q, box) => [...box.querySelectorAll(q)].find(shown) || null;

  /* What to press now. Where a small screen has the button in a sheet, it is first the tab that leads there. */
  function target() {
    const { do: command, point, ids } = step(), box = dialog(), page = document.querySelector('.game-screen');
    if (!box && ids && placing()) return find('.aim:not([hidden]) [data-do="aim:yes"]', page) || (ids(game()).length === 1 ? placing() : null);
    const q = typeof point === 'function' ? point(game()) : point;
    if (q) return find(q, box || page);
    if (!command || game().current !== ME) return null;
    return find(`[data-do="${command}"]`, box || page) || (box ? null : find('[data-do="build"]', page));
  }

  function mark(node) {
    if (marked && marked !== node) marked.removeAttribute('data-coach');
    marked = node;
    if (node && !node.hasAttribute('data-coach')) node.setAttribute('data-coach', '');
  }

  /* Runs with every picture, because the map may move, a dialog may open and the page may draw a button anew at any time. */
  function frame() {
    if (!on()) return clear();          // another game has been opened, such as an online one
    next = requestAnimationFrame(frame);
    const box = dialog(), home = !box ? document.body : box.matches('.wide, .sheet') && !box.querySelector('#more-title, #log-title, #players-title, #hand-title') ? box : null;
    if (home && coach.parentNode !== home) {
      if (box) box.querySelector('.dialog-head').after(coach); else document.body.append(coach);
      moved = moved || coach.contains(document.activeElement);
    }
    coach.hidden = !home;
    say();
    const node = home ? target() : null, onMap = !!node && !!node.closest('#board-map');
    mark(onMap ? null : node);
    // For a moment, because a dialog may still be on its way in, and then the player may scroll.
    if (node !== seen) { seen = node; settle = performance.now() + 500; }
    if (node && !onMap && performance.now() < settle) node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    circle(onMap ? node : null);
    coach.classList.toggle('is-inside', !!box);
    if (!box && home) place(node);
    if (moved) { moved = false; focus(node); }
  }

  /* Only when the words change, so that a screen reader reads them once. */
  function say() {
    const { title, text, next: button, art } = step(), line = typeof text === 'function' ? text() : text, now = at + line;
    if (now === words) return;
    words = now;
    const last = STEPS.length - 1;
    coach.querySelector('.coach-head p').textContent = `Step ${at + 1} of ${last + 1}`;
    coach.style.setProperty('--done', at / last);
    coach.querySelector('.coach-say').innerHTML = `<h2>${title}</h2><p>${line}</p>${art ? IT.PortDialog.art[art]() : ''}`;
    const go = coach.querySelector('.coach-next');
    go.hidden = !button;
    go.textContent = button || '';
  }

  /* When a step begins, the keyboard goes where there is something to do. ui.js would take it back to the last button. Within a step
   * ui.js and the dialogs know better. */
  function focus(node) {
    if (step().next) return coach.querySelector('.coach-next').focus({ preventScroll: true });
    if (node) (node.matches('label') ? node.querySelector('input') : node).focus({ preventScroll: true });
  }

  function circle(node) {
    ring.hidden = !node;
    if (!node) return;
    const { left, top, width, height } = node.getBoundingClientRect(), size = Math.max(46, Math.min(96, Math.max(width, height) + 12));
    ring.style.cssText = `left:${(left + width / 2 - size / 2).toFixed(1)}px;top:${(top + height / 2 - size / 2).toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px`;
  }

  /* In the corner of the map where the card covers least, and the same one as before if that is as good. */
  function place(node) {
    const map = document.querySelector('.board-panel').getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = coach, gap = 10;
    const view = { left: Math.max(map.left, 0), right: Math.min(map.right, innerWidth), top: Math.max(map.top, 0), bottom: Math.min(map.bottom, innerHeight) };
    const log = find('.log-strip', document.querySelector('.board-panel'));
    if (log) view.bottom = Math.min(view.bottom, log.getBoundingClientRect().top);
    // What must not be covered, how much that matters, and how far to keep away from it.
    const all = (q, ...rest) => [...document.querySelectorAll(q)].map(n => [n, ...rest]);
    const avoid = [[node, 60, 12], [node, 2, 70], ...all('#board-map .pick', 6, 0), ...all('.aim', 60, 4), ...all('.board-panel :is(.plaques, .prompt, .turn-pill)', 3, 4), ...all('.map-tiles', .4, 0), ...all('.dashboard, .topbar', 1, 0), ...all('.game-screen > :is(.plaques, .prompt)', 1, 0)]
      .filter(([n]) => shown(n)).map(([n, ...rest]) => [n.getBoundingClientRect(), ...rest]);
    // A tap on a place brings up the question below the map. Leave room for it, so that the card need not jump.
    if (touch() && placing()) avoid.push([{ left: view.left, right: view.right, top: view.bottom - 62, bottom: view.bottom }, 30, 0]);
    const span = (from, to, low, high) => Math.max(0, Math.min(to, high) - Math.max(from, low));
    const over = (x, y) => avoid.reduce((sum, [r, weight, far]) => sum + weight * span(x, x + w, r.left - far, r.right + far) * span(y, y + h, r.top - far, r.bottom + far), 0);
    // The last two are for a phone with hardly any map: over the buttons, or over the players.
    const spots = ['bottom left', 'bottom right', 'top right', 'top left', 'low left', 'high left'].map(name => {
      const x = name.includes('right') ? view.right - w - gap : view.left + gap;
      const y = name.includes('bottom') ? view.bottom - h - gap : name.includes('top') ? view.top + gap : name.includes('low') ? innerHeight - h - gap : gap;
      const spot = { name, x: Math.max(gap, x), y: Math.max(gap, Math.min(y, innerHeight - h - gap)) };
      return { ...spot, cost: over(spot.x, spot.y) };
    });
    const best = spots.reduce((a, b) => (b.cost < a.cost - 1 ? b : a)), old = spots.find(s => s.name === corner), spot = old && old.cost <= best.cost * 1.15 + 200 ? old : best;
    corner = spot.name;
    coach.style.left = Math.round(spot.x) + 'px';
    coach.style.top = Math.round(spot.y) + 'px';
  }

  /* main.js says so when somebody is here for the first time. The start menu then makes the offer once. */
  let newcomer = false;
  function offer() { const yes = newcomer; newcomer = false; return yes; }

  IT.Tutorial = {
    start, stop, on, why, narrow, objection, rival, look, blocked, offer, greet() { newcomer = true; },
    create, load, STEPS, DICE        // for the tests
  };
})(globalThis.IT = globalThis.IT || {});
