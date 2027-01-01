/* ui.js: everything around the map. It turns the state into panels, and clicks into actions.
 *
 * update() redraws from the state after every move and never changes the state itself. Every
 * button carries data-do="command". One listener sends it to run(), which asks why(command)
 * first. That same answer greys out the button and fills its tooltip, so what the button
 * looks like and what it does cannot disagree.
 */
(function (IT) {
  'use strict';

  const S = IT.State, Rules = IT.Rules, { topo } = IT.Board, { svg } = IT.Icons, { card, die } = IT.CardArt;
  const ME = 0;                       // the human always sits in seat 0
  const el = id => document.getElementById(id);
  const low = r => IT.RES_INFO[r].name.toLowerCase();
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const escape = text => String(text).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  let game = null, state = null;
  let mode = null;                    // 'road', 'outpost' or 'haven' while choosing a place
  let lastEntry = null;               // newest log entry already announced
  let agreedWith = null;              // the rival whose open offer the human has accepted

  /* ---- What is going on? ---------------------------------------------------------------- */

  const myMove = () => S.waitingOn(state).includes(ME);
  const nameOf = id => state.players[id].name;

  /* The headline over the map: what to do now, and why. */
  function prompt() {
    const say = (title, hint) => ({ title, hint: hint || '' });
    if (state.phase === 'over') {
      return state.winner === ME ? say('You win the island!', 'Look around, or open the results again.')
        : say(nameOf(state.winner) + ' wins the island', 'Look around, or open the results again.');
    }
    if (game.paused) return say('Game paused', 'Nothing moves until you resume.');
    if (!myMove()) {
      const id = S.waitingOn(state)[0];
      if (state.proposal) return say(nameOf(id) + ' is thinking it over', 'A trade offer is on the table.');
      const doing = { setup: 'is choosing a place to land', roll: 'is about to roll', discard: 'is losing cards to the raid', raider: 'is moving the raider', steal: 'is moving the raider', main: 'is making plans' };
      return say(nameOf(id) + ' ' + doing[state.phase], state.phase === 'setup' ? 'Everyone places two outposts, each with a road.' : '');
    }
    if (state.proposal) {
      return state.proposal.from === ME ? say('Your offer is on the table', 'Pick a rival who agreed, or take it back.')
        : say(nameOf(state.proposal.from) + ' offers you a trade', 'Accept it or turn it down.');
    }
    switch (state.phase) {
      case 'setup':
        if (state.setup.need === 'road') return say('Add a road', 'Pick a glowing path beside your new outpost.');
        return state.setup.index < state.players.length
          ? say('Place your first outpost', 'Pick a glowing corner. More dots under a number means it is rolled more often.')
          : say('Place your second outpost', 'You start with one card from each tile around it.');
      case 'roll': return say('Roll the dice', 'Every tile with that number pays the buildings beside it.');
      case 'discard': return say('Hand in ' + plural(state.discards[ME], 'card'), 'The raid costs large hands half their cards.');
      case 'raider': return say('Move the raider', 'Pick a tile. It pays nothing while the raider stands there.');
      case 'steal': return say('Choose who to rob', 'You take one card at random.');
      default:
        if (state.freeRoads > 0) return say('Place a free road', plural(state.freeRoads, 'free road') + ' left. Pick a glowing path.');
        if (mode === 'road') return say('Choose a path', 'Your road will join your own network.');
        if (mode === 'outpost') return say('Choose a corner', 'Corners next to another building are not allowed.');
        if (mode === 'haven') return say('Choose an outpost', 'It becomes a haven and collects double.');
        return say('Build, trade or end your turn', 'You can do as much as your cards allow.');
    }
  }

  /* The places the human may click right now, for render.js to light up. */
  function targets() {
    if (game.paused || state.proposal || !myMove()) return null;
    const list = (kind, piece, ids) => (ids.length ? { kind, piece, ids, color: IT.SEATS[ME].color } : null);
    if (state.phase === 'setup') {
      return state.setup.need === 'outpost' ? list('vertex', 'outpost', S.outpostSpots(state, ME))
        : list('edge', 'road', topo.vertices[state.setup.vertex].edges.filter(e => state.roads[e] === undefined));
    }
    if (state.phase === 'raider') return list('hex', 'raider', topo.hexes.map(h => h.id).filter(h => h !== state.raider));
    if (state.phase !== 'main') return null;
    if (mode === 'road') return list('edge', 'road', S.roadSpots(state, ME));
    if (mode === 'outpost') return list('vertex', 'outpost', S.outpostSpots(state, ME));
    if (mode === 'haven') return list('vertex', 'haven', S.havenSpots(state, ME));
    return null;
  }

  /* ---- Commands ----------------------------------------------------------------------------- */

  /* Why is a command not possible now? null means go ahead. */
  function why(command) {
    const [verb, arg] = command.split(':');
    if (!['roll', 'end', 'road', 'outpost', 'haven', 'card', 'trade', 'play'].includes(verb)) return null;
    if (state.phase === 'over') return 'The game is over.';
    if (game.paused) return 'The game is paused.';
    if (state.phase === 'setup') return 'Place your outposts and roads first.';
    if (state.current !== ME) return 'It is ' + nameOf(state.current) + '’s turn.';
    if (state.phase === 'raider') return 'Move the raider first.';
    if (state.phase === 'discard' || state.phase === 'steal' || state.proposal) return 'Finish what you started first.';
    if (state.freeRoads > 0 && ['outpost', 'haven'].includes(verb)) return 'Place your free roads first.';
    switch (verb) {
      case 'roll': return Rules.validate(state, { type: 'roll', player: ME });
      case 'end': return Rules.validate(state, { type: 'endTurn', player: ME });
      case 'play': return IT.Cards.playBlocker(state, { player: ME, card: arg });
      case 'trade': return Rules.help.mainPhase(state, { player: ME }) ||
        (S.handSize(state.players[ME]) ? null : 'You have no cards to trade.');
      default: return Rules.buildBlocker(state, ME, verb);
    }
  }

  function act(action) {
    const result = game.act({ player: ME, ...action });
    if (!result.ok) refuse(result.error);
    return result;
  }

  function refuse(reason) {
    toast(reason, 'bad');
    IT.Audio.play('error');
  }

  function run(command) {
    hideTip();
    const reason = why(command);
    if (reason) return refuse(reason);
    const [verb, arg] = command.split(':');
    switch (verb) {
      case 'roll': return act({ type: 'roll' });
      case 'end': mode = null; return act({ type: 'endTurn' });
      case 'card': return act({ type: 'buyCard' });
      case 'road': case 'outpost': case 'haven':
        if (state.freeRoads > 0) return focusMap();
        mode = mode === verb ? null : verb;
        IT.Audio.play('click');
        return update([]);
      case 'play':
        if (arg === 'surge') return IT.Dialogs.open('surge');
        mode = null;
        return act({ type: 'playCard', card: arg });
      case 'trade': mode = null; update([]); return IT.Dialogs.open('trade');
      case 'cancel': mode = null; return update([]);
      case 'new': return state.phase === 'over' ? game.newGame() : IT.Dialogs.open('confirmNew');
      case 'restart': return state.phase === 'over' ? game.restart() : IT.Dialogs.open('confirmRestart');
      case 'pause': return pause();
      case 'sound': return game.setSetting('sound', !game.settings.sound);
      case 'log': return toggleLog();
      case 'rules': case 'settings': case 'menu': case 'result': return IT.Dialogs.open(verb);
    }
  }

  function pause() {
    if (state.phase === 'over') return refuse('The game is over.');
    game.setPaused(!game.paused);
    if (game.paused) el('resume').focus();
    else focusDashboard();
  }

  /* A glowing place on the map was chosen. */
  function pick({ kind, id }) {
    if (state.phase === 'setup') act(kind === 'edge' ? { type: 'setupRoad', edge: id } : { type: 'setupOutpost', vertex: id });
    else if (kind === 'hex') act({ type: 'moveRaider', hex: id });
    else {
      const type = { road: 'buildRoad', outpost: 'buildOutpost', haven: 'buildHaven' }[mode];
      if (!type) return;
      mode = null;              // one piece per press, so nothing is built by accident
      act(kind === 'edge' ? { type, edge: id } : { type, vertex: id });
    }
  }

  /* ---- Drawing helpers --------------------------------------------------------------------------- */

  const drawn = new WeakMap();
  /* Replace a panel's contents only when they changed, keeping keyboard focus and scrolling. */
  function setHTML(box, html) {
    if (drawn.get(box) === html) return;
    const active = box.contains(document.activeElement) ? document.activeElement : null;
    const command = active && active.dataset.do;
    const row = box.querySelector('.dev-row'), left = row ? row.scrollLeft : 0;
    box.innerHTML = html;
    drawn.set(box, html);
    const again = box.querySelector('.dev-row');
    if (again) again.scrollLeft = left;
    if (active) {
      const same = command && box.querySelector(`[data-do="${command}"]`);
      if (same) same.focus({ preventScroll: true }); else focusDashboard();
    }
  }

  /* Attributes shared by every button: its command, whether it is available, and its tooltip.
   * The reason it is unavailable comes first, then the rule. */
  function button(command, tip, label) {
    const reason = why(command);
    return ` type="button" data-do="${command}"${reason ? ' aria-disabled="true"' : ''}` +
      ` data-tip="${escape((reason ? reason + '|' : '') + tip)}"` +
      (label ? ` aria-label="${escape(label + (reason ? ' ' + reason : ''))}"` : '');
  }

  const costText = cost => IT.RESOURCES.filter(r => cost[r]).map(r => cost[r] + ' ' + low(r)).join(', ');

  /* ---- Top bar --------------------------------------------------------------------------------------- */

  function drawTools() {
    const sound = game.settings.sound;
    const tool = (command, icon, text, tip, extra = '') =>
      `<button class="btn quiet" type="button" data-do="${command}" data-tip="${tip}"${extra}>${svg(icon)}<span>${text}</span></button>`;
    setHTML(el('tools'),
      tool('new', 'plus', 'New Game', 'Start again on a new island') +
      tool('restart', 'restart', 'Restart', 'Start again on this same island') +
      (game.paused ? tool('pause', 'play', 'Resume', 'Carry on playing (P)') : tool('pause', 'pause', 'Pause', 'Stop the game for a while (P)')) +
      tool('rules', 'rules', 'Rules', 'How to play') +
      tool('settings', 'settings', 'Settings', 'Players, difficulty, board and pace') +
      tool('sound', sound ? 'sound' : 'mute', 'Sound', sound ? 'Sound is on' : 'Sound is off', ` aria-pressed="${sound}"`));
  }

  /* ---- Over the map -------------------------------------------------------------------------------------- */

  function drawBoardTexts() {
    const { title, hint } = prompt(), mine = myMove() && state.phase !== 'over';
    setHTML(el('prompt-title'), escape(title));
    setHTML(el('prompt-hint'), escape(hint));
    const pill = el('turn-pill'), id = state.phase === 'over' ? state.winner : state.current;
    pill.style.setProperty('--pc', IT.SEATS[id].color);
    setHTML(pill, state.phase === 'over' ? 'Game over' : (id === ME ? 'Your turn' : nameOf(id) + '’s turn') +
      (state.phase === 'setup' ? ', landing' : ', round ' + Math.ceil(state.turn / state.players.length)));
    document.title = mine ? 'Your turn | Island Traders' : 'Island Traders';
    el('veil').hidden = !game.paused;
  }

  function drawPlaques() {
    const over = state.phase === 'over';
    setHTML(el('plaques'), state.players.map(p => {
      const s = S.score(state, p.id), points = p.human || over ? s.total : s.visible, road = S.roadLength(state, p.id);
      const stat = (icon, n, tip, award) => `<li data-tip="${tip}"${award ? ' class="holds-award"' : ''}>${svg(icon)}<span class="sr-only">${tip}: </span>${n}</li>`;
      return `
      <li class="plaque${state.current === p.id && !over ? ' is-active' : ''}" style="--pc:${IT.SEATS[p.id].color}">
        <span class="plaque-crest">${svg('outpost')}</span>
        <b class="plaque-name">${p.name}${S.isGuarded(state, p.id) ? `<span data-tip="Raider Guard is active">${svg('shield')}</span>` : ''}</b>
        <span class="plaque-points" data-tip="Victory points${p.human ? '' : ' that everyone can see'}">${svg('star')}<span class="sr-only">Points: </span>${points}</span>
        <ul class="plaque-stats">${
          stat('hand', S.handSize(p), 'Resource cards in hand')}${
          stat('card', p.cards.length, 'Development cards held')}${
          stat('link', p.links, 'Trade links' + (s.network ? ', the largest trading network' : ''), s.network)}${
          stat('route', road, 'Longest road' + (s.road ? ', the longest of all' : ''), s.road)}</ul>
      </li>`;
    }).join(''));
  }

  const LOG_ICON = { roll: 'dice', gain: 'hand', build: 'outpost', raider: 'raider', trade: 'trade', card: 'card', award: 'star' };
  const logColor = e => (e.player === null ? '#b9ad95' : IT.SEATS[e.player].color);

  function drawLog() {
    const entry = e => `<li style="--pc:${logColor(e)}">${LOG_ICON[e.kind] ? svg(LOG_ICON[e.kind]) : ''}${escape(e.text)}</li>`;
    const newest = state.log.slice().reverse();
    setHTML(el('log-list'), newest.slice(0, 10).map(entry).join(''));
    const full = el('log-full');
    if (full.hidden) return;
    const rounds = new Map();
    for (const e of newest) {
      const round = Math.ceil(e.turn / state.players.length);
      rounds.set(round, (rounds.get(round) || '') + entry(e));
    }
    setHTML(full, [...rounds].map(([n, html]) => `<h3>${n ? 'Round ' + n : 'Landing'}</h3><ol>${html}</ol>`).join(''));
  }

  function toggleLog(open = el('log-full').hidden) {
    el('log-full').hidden = !open;
    el('log-more').setAttribute('aria-expanded', open);
    el('log-more').textContent = open ? 'Close' : 'Show all';
    drawLog();
  }

  /* ---- Dashboard -------------------------------------------------------------------------------------------- */

  const pile = n => Math.max(0, Math.min(3, n - 1));   // card edges visible under the top card

  const resCard = (r, n) => `
    <li class="res-card${n ? (n > 9 ? ' many' : '') : ' empty'}" data-pile="${pile(n)}" data-res="${r}" style="--rc:${IT.RES_INFO[r].color}" data-tip="${IT.RES_INFO[r].from} pay ${low(r)}">
      <span class="res-pic">${svg(r)}</span><b class="res-num">${n}</b><span class="res-name">${IT.RES_INFO[r].name}</span>
    </li>`;

  const BUILDS = {
    road: { colour: 'jungle', label: 'Build Road', tip: 'A road joins your own road, outpost or haven. Five in a row can earn the longest road.' },
    outpost: { colour: 'clay', label: 'Build Outpost', tip: 'An outpost goes on your road, at least two paths from any other building. Worth 1 point.' },
    haven: { colour: 'plum', label: 'Upgrade Outpost', html: 'Upgrade<span class="opt"> Outpost</span>', tip: 'Turns one of your outposts into a haven. Collects double and is worth 2 points.' },
    card: { colour: '', label: 'Buy Card', tip: 'Draw a development card. You can play it from your next turn.' }
  };

  function buildButton(piece, hand, left) {
    const b = BUILDS[piece], cost = IT.COSTS[piece], need = IT.RESOURCES.filter(r => cost[r]);
    const active = mode === piece, free = piece === 'road' && state.freeRoads > 0;
    const label = active ? 'Cancel. ' + b.label + '.' : `${b.label}. Costs ${costText(cost)}. ${left} left.`;
    return `
    <button class="btn build ${b.colour}"${button(piece, b.tip + ' Costs ' + costText(cost) + '.', label)}${active ? ' aria-pressed="true"' : ''}>
      <span class="bay">${svg(piece)}<span>${left}<small> left</small></span></span>
      <b class="build-name">${active && !free ? 'Cancel' : b.html || b.label}</b>
      <span class="cost">${free ? `<span>${plural(state.freeRoads, 'free road')}</span>`
        : need.map(r => `<span${hand[r] < cost[r] ? ' class="short"' : ''}>${svg(r)}${cost[r]}</span>`).join('')}</span>
    </button>`;
  }

  /* Cards of one kind lie in one pile. A pile is playable if any card in it is. */
  function devCards(me) {
    return Object.keys(IT.CARDS).filter(t => me.cards.some(c => c.type === t)).map(type => {
      const held = me.cards.filter(c => c.type === type), info = IT.CARDS[type], n = held.length;
      const counts = type === 'cache', fresh = !counts && held.every(c => c.turn >= state.turn);
      const label = counts ? `Counts ${plural(n, 'point')}` : fresh ? 'Play next turn' : 'Play';
      return `
      <li><button class="dev-card${counts ? ' counts' : fresh ? ' wait' : ''}" data-pile="${pile(n)}"${button('play:' + type, info.text, `${info.name}${n > 1 ? ', ' + n + ' cards' : ''}. ${info.text}`)}>
        ${card(type)}<b class="dev-name">${info.name}</b><span class="dev-text">${info.short}</span>
        <span class="dev-state">${label}</span>${n > 1 ? `<span class="dev-count">x${n}</span>` : ''}
      </button></li>`;
    }).join('');
  }

  /* Pegs on the way to an award. When a rival holds it, the goal is one more than they have. */
  function pegs(n, goal, marks) {
    if (goal > 8) return `<span class="track" aria-hidden="true"><i class="goal">+2 at ${goal}</i></span>`;
    return '<span class="track" aria-hidden="true">' + Array.from({ length: goal }, (_, i) => i + 1).map(i => {
      const mark = i === goal ? '+2' : marks[i] || '';
      return `<i class="${mark ? 'goal ' : ''}${i <= n ? 'on' : ''}">${mark}</i>`;
    }).join('') + '</span>';
  }

  function drawDashboard() {
    const me = state.players[ME], total = S.score(state, ME).total, hand = S.handSize(me), left = S.piecesLeft(state, ME);
    const over = state.phase === 'over', rolled = state.dice ? state.dice[0] + state.dice[1] : 0;
    const beforeRoll = state.phase === 'roll' || state.resumePhase === 'roll', rollNext = !why('roll');
    const roller = beforeRoll ? null : state.current;
    const roadGoal = state.longestRoad.player > 0 ? state.longestRoad.length + 1 : IT.LONGEST_ROAD_MIN;
    const linkGoal = state.network.player > 0 ? state.network.links + 1 : IT.NETWORK_MIN;
    const rate = S.marketRate(state, ME), road = S.roadLength(state, ME);
    const handText = hand > IT.HAND_LIMIT
      ? `<p class="hand-size over" data-tip="When a 7 is rolled, anyone with more than ${IT.HAND_LIMIT} cards loses half">${svg('hand')}${hand} cards: a 7 costs you half</p>`
      : `<p class="hand-size">${svg('hand')}${plural(hand, 'card')}</p>`;

    setHTML(el('dashboard'), `<div class="dash-body">
      <header class="dash-head">
        <span class="seat" style="--pc:${IT.SEATS[ME].color}">${svg('outpost')}</span>
        <div class="who"><h2>You</h2><p>${escape(prompt().title)}</p></div>
        <p class="vp" data-tip="Outposts 1, havens 2, longest road 2, largest trading network 2, Hidden Cache 1"><b>${total}</b> <span>/ ${IT.WIN_POINTS}</span> <small>points</small></p>
      </header>
      <section class="tray res-tray" aria-label="Resources">
        <div class="dash-title"><h3>Resources</h3>${handText}</div>
        <ul class="res-cards">${IT.RESOURCES.map(r => resCard(r, me.hand[r])).join('')}</ul>
      </section>
      <section class="dash-build" aria-label="Build and trade">
        <div class="dash-title"><h3>Build and trade</h3>${beforeRoll && state.current === ME ? '<p>After you roll</p>' : ''}</div>
        <div class="build-grid" style="--pc:${IT.SEATS[ME].color}">
          ${buildButton('road', me.hand, left.road)}${buildButton('outpost', me.hand, left.outpost)}
          ${buildButton('haven', me.hand, left.haven)}${buildButton('card', me.hand, state.deck.length)}
          <button class="btn build wide deep2"${button('trade', 'Swap cards with the market or with your rivals. Trading earns trade links.')}>
            <span class="bay">${svg('trade')}</span><b class="build-name">Trade</b>
            <span class="cost"><span>Market rate ${rate} for 1</span></span>
          </button>
        </div>
      </section>
      <section class="dash-dev" aria-label="Development cards">
        <div class="dash-title"><h3>Development cards</h3><p>${state.cardPlayed && state.current === ME ? 'One played this turn' : 'Play one per turn'}</p></div>
        ${me.cards.length ? `<ul class="dev-row">${devCards(me)}</ul>`
          : `<p class="dev-empty">${svg('card')}<span><b>No cards yet</b>Buy one for a surprise: free roads, extra resources or a secret point.</span></p>`}
      </section>
      <section class="dash-turn" aria-label="Turn">
        <div class="dash-title"><h3>Turn</h3><p>${!rolled ? 'No rolls yet' : roller === null ? 'Last roll was ' + rolled : (roller === ME ? 'You' : nameOf(roller)) + ' rolled ' + rolled}</p></div>
        <div class="turn-row">
          <span class="dice${rollNext ? ' ready' : ''}" role="img" aria-label="${rolled ? 'Dice show ' + state.dice.join(' and ') : 'Dice'}">${(state.dice || [5, 2]).map(die).join('')}</span>
          ${over ? `
          <button class="btn next" type="button" data-do="result">${svg('star')}Results</button>
          <button class="btn clay" type="button" data-do="new">${svg('plus')}New Game</button>` : `
          <button class="btn${rollNext ? ' next' : ''}"${button('roll', 'Roll two dice to start your turn (R)')}>${svg('dice')}Roll Dice</button>
          <button class="btn coral"${button('end', 'Pass the dice to the next player (E)')}>${svg('endturn')}End Turn</button>`}
        </div>
      </section>
      <section class="dash-stats" aria-label="Awards">
        <p class="stat" data-tip="Your longest unbroken road. The longest of all, with at least ${IT.LONGEST_ROAD_MIN}, is worth 2 points.">${svg('route')}Longest road <b>${road}</b>${pegs(road, roadGoal, {})}</p>
        <p class="stat" data-tip="The first market trade and the first trade with each rival in a turn add a link. ${IT.LINKS_FOR_RATE} links improve your market rate. The most links, at least ${IT.NETWORK_MIN}, are worth 2 points.">${svg('link')}Trade links <b>${me.links}</b>${pegs(me.links, linkGoal, { [IT.LINKS_FOR_RATE]: '3:1' })}</p>
      </section>
    </div>`);
  }

  /* Where the keyboard goes when the thing it was on has gone. */
  function focusDashboard() {
    const find = c => el('dashboard').querySelector(`[data-do="${c}"]`);
    const open = ['roll', 'end', 'result'].map(find).find(b => b && !b.hasAttribute('aria-disabled'));
    (open || find('roll') || find('result')).focus({ preventScroll: true });
  }
  /* After a keyboard command that needs a place, go straight to the glowing places. */
  function focusMap() {
    const spot = el('board-map').querySelector('[role="button"][tabindex="0"]');
    if (spot) spot.focus({ preventScroll: true });
  }

  /* ---- Tooltip: one floating label for the whole page ---------------------------------------------------------- */

  let tipOwner = null;

  function showTip(owner) {
    const tip = el('float-tip'), parts = owner.dataset.tip.split('|');
    tipOwner = owner;
    tip.innerHTML = parts.length > 1 ? `<b>${escape(parts[0])}</b>${escape(parts[1])}` : escape(parts[0]);
    tip.hidden = false;
    const at = owner.getBoundingClientRect(), box = tip.getBoundingClientRect();
    const middle = at.left + at.width / 2, x = Math.max(8, Math.min(innerWidth - box.width - 8, middle - box.width / 2));
    const below = at.top - box.height - 10 < 0;
    tip.classList.toggle('below', below);
    tip.style.left = x + 'px';
    tip.style.top = (below ? at.bottom + 9 : at.top - box.height - 9) + 'px';
    tip.style.setProperty('--x', Math.max(12, Math.min(box.width - 12, middle - x)) + 'px');
  }
  function hideTip() { tipOwner = null; el('float-tip').hidden = true; }

  function wireTips() {
    const ownerOf = target => target.closest && target.closest('[data-tip]');
    document.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      const owner = ownerOf(e.target);
      if (owner && owner !== tipOwner) showTip(owner); else if (!owner && tipOwner) hideTip();
    });
    document.addEventListener('focusin', e => {
      const owner = ownerOf(e.target);
      if (owner && e.target.matches(':focus-visible')) showTip(owner); else hideTip();
    });
    document.addEventListener('focusout', hideTip);
    document.addEventListener('scroll', hideTip, true);
  }

  /* ---- Toasts, sounds and announcements --------------------------------------------------------------------------- */

  function toast(text, kind, icon) {
    const box = el('toasts'), note = document.createElement('div');
    note.className = 'toast ' + (kind || '');
    note.innerHTML = (icon ? svg(icon) : '') + `<span>${escape(text)}</span>`;
    for (const old of [...box.children]) if (old.textContent === note.textContent) old.remove();
    box.append(note);
    while (box.children.length > 3) box.firstChild.remove();
    if (kind === 'bad') el('live').textContent = text;
    setTimeout(() => note.remove(), kind === 'bad' ? 3000 : 4200);
  }

  /* News worth interrupting for: things that happen to the human, or to the awards. */
  function tell(events) {
    for (const e of events) {
      if (e.type === 'steal' && e.victim === ME) toast(`${nameOf(e.player)} took 1 ${low(e.res)} from you`, 'bad', 'raider');
      if (e.type === 'steal' && e.player === ME) toast(`You took 1 ${low(e.res)} from ${nameOf(e.victim)}`, 'good', e.res);
      if (e.type === 'buyCard' && e.player === ME) toast('You drew ' + IT.CARDS[e.card].name, 'good', 'card');
      if (e.type === 'raiderRoll') toast('A 7! The raider is on the move', '', 'raider');
      if (e.type === 'trade' && e.with === ME) toast('You traded with ' + nameOf(e.player), 'good', 'trade');
      if (e.type === 'trade' && agreedWith === e.player && e.with !== ME) toast(`${nameOf(e.player)} traded with ${nameOf(e.with)} instead`, '', 'trade');
    }
    const fresh = state.log.slice(state.log.indexOf(lastEntry) + 1);
    lastEntry = state.log[state.log.length - 1] || null;
    for (const e of fresh) if (e.kind === 'award' && state.phase !== 'over') toast(e.text, e.player === ME ? 'good' : '', 'star');
    if (fresh.length) el('live').textContent = fresh.map(e => e.text).join(' ');
  }

  const SOUNDS = [['win', 'win'], ['raiderRoll', 'raider'], ['steal', 'raider'], ['raider', 'raider'], ['roll', 'roll'], ['trade', 'trade'], ['playCard', 'card'], ['buyCard', 'card'], ['build', 'build']];
  function playSounds(events) {
    const first = SOUNDS.find(([type]) => events.some(e => e.type === type));
    if (first) IT.Audio.play(first[1]);
    if (events.some(e => e.type === 'gain' && e.player === ME)) setTimeout(() => IT.Audio.play('gain'), 420);
    if (events.some(e => e.type === 'turn' && e.player === ME)) IT.Audio.play('turn');
  }

  /* Short movements on the dashboard. The elements are new after every redraw, so there is
   * nothing to clean up. */
  function liven(events) {
    const board = el('dashboard');
    for (const e of events) {
      if (e.type === 'roll') board.querySelector('.dice').classList.add('rolling');
      const gains = e.type === 'gain' && e.player === ME ? e.gains : e.type === 'steal' && e.player === ME ? { [e.res]: 1 } : {};
      for (const r in gains) if (gains[r]) board.querySelector(`[data-res="${r}"]`).classList.add('gained');
    }
  }

  /* ---- Update ---------------------------------------------------------------------------------------------------------- */

  function update(events, action) {
    state = game.state;
    if (state.phase === 'main' && state.current === ME && state.freeRoads > 0) mode = 'road';
    else if (mode && (state.current !== ME || state.phase !== 'main' || Rules.buildBlocker(state, ME, mode))) mode = null;
    if (tipOwner && !tipOwner.isConnected) hideTip();
    drawTools();
    drawBoardTexts();
    drawPlaques();
    drawLog();
    drawDashboard();
    if (tipOwner && !tipOwner.isConnected) hideTip();
    IT.Render.draw(state, targets());
    if (events.length) {
      IT.Render.animate(state, events);
      liven(events);
      playSounds(events);
      tell(events);
    }
    const offer = state.proposal;
    agreedWith = offer && offer.from !== ME && offer.replies[ME] ? offer.from : null;
    IT.Dialogs.sync(state, events, action);
  }

  function newBoard() {
    state = game.state;
    mode = null;
    lastEntry = state.log[state.log.length - 1] || null;
    el('toasts').replaceChildren();
    toggleLog(false);
    IT.Render.newBoard(state);
    update([]);
  }

  /* ---- Setting up ---------------------------------------------------------------------------------------------------------- */

  const KEYS = { r: 'roll', e: 'end', 1: 'road', 2: 'outpost', 3: 'haven', 4: 'card', t: 'trade', p: 'pause' };

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || IT.Dialogs.isOpen()) return;
    if (e.key === 'Escape') {
      hideTip();
      if (!el('log-full').hidden) { toggleLog(false); el('log-more').focus(); }
      else if (mode && !state.freeRoads) run('cancel');
      return;
    }
    const command = KEYS[e.key.toLowerCase()];
    if (!command) return;
    e.preventDefault();
    run(command);
    if (['road', 'outpost', 'haven'].includes(command) || state.phase === 'raider') focusMap();
  }

  function init(controller) {
    game = controller;
    IT.Icons.mount();
    el('resume').innerHTML = svg('play') + 'Resume';
    IT.Render.init(el('board-map'), pick);
    IT.Dialogs.init(game);
    el('brand-mark').innerHTML = '<use href="#ba-hex" fill="#4fa6c6"/><path d="M-44 25C-26 12 28 12 44 25L0 52z" fill="#f2dfae"/>' +
      '<use href="#ba-palm" transform="translate(-5 27)scale(1.75)"/><use href="#ba-rim"/>';
    document.querySelector('.game-screen').addEventListener('click', e => {
      const target = e.target.closest('[data-do]');
      if (target) run(target.dataset.do);
    });
    document.addEventListener('keydown', onKey);
    wireTips();
  }

  IT.UI = { init, newBoard, update, toast, run, focusDashboard };
})(globalThis.IT = globalThis.IT || {});
