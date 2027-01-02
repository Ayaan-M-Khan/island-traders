/* ui.js: everything around the map. It turns the state into panels, and clicks into actions.
 *
 * update() redraws from the state after every move and never changes the state itself. Every
 * button carries data-do="command". One listener sends it to run(), which asks why(command)
 * first. That same answer greys out the button and fills its tooltip, so what the button
 * looks like and what it does cannot disagree.
 *
 * "You" is whoever sits at this screen, in seat ME. Online that can be any seat, other people
 * have real names, and a guest's state is only what that seat may see of the host's game.
 * Room.info() knows the rest: whose line has dropped, and for whom the computer plays.
 *
 * On a `small` screen the same parts lie elsewhere. The players, the prompt and the log line leave
 * the map, and the dashboard becomes a dock with the hand, four tabs and the dice. What there is no
 * room for is in the sheets of sheets.js, which draws it with the `parts` from here.
 *
 * 1 what is going on   2 commands   3 drawing helpers   4 top bar   5 over the map   6 dashboard
 * 7 where the keyboard is   8 tooltip   9 news   10 update   11 setting up
 */
(function (IT) {
  'use strict';

  const S = IT.State, Rules = IT.Rules, { topoOf } = IT.Board, { svg } = IT.Icons, { card, die } = IT.CardArt;
  const el = id => document.getElementById(id);
  const low = r => IT.RES_INFO[r].name.toLowerCase();
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const list = new Intl.ListFormat('en-GB');   // a, b and c
  /* Names and log entries may come from somebody else's browser. Nothing enters the page unescaped. */
  const escape = text => String(text).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

  let game = null, state = null;
  let ME = 0;                         // the seat of whoever is at this screen
  let room = null;                    // the online room we are in, or null: see Room.info()
  let mode = null;                    // 'road', 'outpost' or 'haven' while choosing a place
  let sending = false;                // a guest's move is on its way to the host
  let agreedWith = null;              // the rival whose open offer you have accepted
  let warned = null;                  // the turn in which End Turn has pointed out unused free roads

  /* ---- 1. What is going on? --------------------------------------------------------------- */

  const myMove = () => S.waitingOn(state).includes(ME);
  const nameOf = id => (id === ME ? 'You' : state.players[id].name);
  const online = () => !!state.online && !!room;              // the game on the table is an online one
  const guest = () => online() && room.role === 'guest';
  const atTable = () => online() && !!room.table;             // the game runs in the server
  const leader = () => { const s = room && room.seats.find(s => s.host); return s ? nameOf(s.seat) : 'the host'; };
  const seatOf = id => (online() && room.seats[id]) || {};    // who sits there, and are they still with us?

  /* Why nobody can play on this screen just now, and the way out. null while all is well. */
  function trouble() {
    if (state.phase === 'over') return null;
    const gone = 'The connection is gone. Trying to get it back.';
    if ((guest() || atTable()) && room.status === 'failed') {
      return { title: 'The connection is lost', text: room.error || 'The game goes on without you for now.', reason: gone, button: ['online', 'people', 'See what you can do'] };
    }
    if (guest() && room.status === 'reconnecting' && room.asleep) {
      return { title: leader() + ' is away for a moment', text: 'They have probably switched to another app. The game goes on as soon as they are back.', reason: 'The host is away for a moment.', button: ['online', 'people', 'Open the room'] };
    }
    if ((guest() || atTable()) && room.status === 'reconnecting') {
      return { title: 'Reconnecting…', text: `The line to the ${atTable() ? 'server' : 'host'} has dropped. Your seat is kept for you.`, reason: gone, button: ['online', 'people', 'Open the room'] };
    }
    if (game.paused && atTable() && !room.pause) return missing();
    if (game.paused) {
      return guest() ? { title: (room.pause || leader()) + ' has paused the game', text: 'Only the host can carry on. Nothing moves until then.', reason: 'The game is paused.' }
        : { title: 'Game paused', text: 'Nothing moves until you resume.', reason: 'The game is paused.', button: ['pause', 'play', 'Resume'] };
    }
    if (seatOf(ME).away) {
      return { title: 'The computer plays for you', text: 'It took over while you were away.', reason: 'The computer plays for you. Take your seat back first.', button: ['back', 'play', 'Take my seat back'] };
    }
    return null;
  }

  /* The game waits for people whose line has dropped: who it is, for how long, and what comes then. */
  function missing() {
    const away = room.seats.filter(s => s.kind === 'human' && !s.connected && !s.away), until = Math.max(0, ...away.map(s => s.until)), them = list.format(away.map(s => s.name));
    const reason = 'The game waits for somebody.', bots = IT.Room.fills();
    if (!away.length) return { title: 'One moment', text: 'The game goes on right away.', reason };
    const then = bots ? `Then a bot plays until ${away.length > 1 ? 'they are' : them + ' is'} back.` : 'There are no bots in this room, so after that the host decides.';
    const text = until > Date.now() ? `The line has dropped. The game waits for them. ${then}` : `The game stays paused until they are back${guest() ? `, or until ${leader()} goes on without them` : ''}.`;
    return { title: 'Waiting for ' + them, text, until, reason, button: guest() ? null : ['goon', 'play', 'Go On Without Them'] };
  }

  /* The headline over the map: what to do now, and why. */
  function prompt() {
    const say = (title, hint) => ({ title, hint: hint || '' });
    const stop = trouble(), { proposal } = state;
    if (state.phase === 'over') {
      return say(state.winner === ME ? 'You win the island!' : nameOf(state.winner) + ' wins the island', 'Look around, or open the results again.');
    }
    if (stop) return say(stop.title, stop.text);
    if (!myMove()) {
      const ids = S.waitingOn(state), they = list.format(ids.map(nameOf)) + (ids.length > 1 ? ' are ' : ' is ');
      if (proposal) return say(they + 'thinking it over', (proposal.from === ME ? 'Your' : 'A') + ' trade offer is on the table.');
      const doing = { setup: 'choosing a place to land', roll: 'about to roll', discard: 'losing cards to the raid', raider: 'moving the raider', steal: 'moving the raider', main: 'making plans' };
      return say(they + doing[state.phase], state.phase === 'setup' ? 'Everyone places two outposts, each with a road.' : '');
    }
    if (proposal) {
      return proposal.from === ME ? say('Your offer is on the table', 'Pick a rival who agreed, or take it back.')
        : say(nameOf(proposal.from) + ' offers you a trade', 'Accept it or turn it down.');
    }
    switch (state.phase) {
      case 'setup':
        if (state.setup.need === 'road') return say('Add a road', 'Pick a glowing path beside your new outpost.');
        return state.setup.index < state.players.length
          ? say('Place your first outpost', 'Pick a glowing corner. More dots under a number means it is rolled more often.')
          : say('Place your second outpost', 'You start with one card from each tile around it.');
      case 'roll': return say('Roll the dice', 'Every tile with that number pays the buildings beside it.');
      case 'discard': return say('Hand in ' + plural(state.discards[ME], 'card'), 'The raid costs large hands half their cards.');
      case 'raider': return say('Move the raider', 'Pick a tile. It stops paying, and you take a card from a rival beside it.');
      case 'steal': return say('Choose who to rob', 'You take one card at random.');
      default:
        if (state.freeRoads > 0) return say('Place ' + plural(state.freeRoads, 'free road'), plural(state.freeRoads, 'free road') + ' left. Pick a glowing path.');
        if (mode === 'road') return say('Choose a path', 'Your road has to join your own network.');
        if (mode === 'outpost') return say('Choose a corner', 'Corners next to another building are not allowed.');
        if (mode === 'haven') return say('Choose an outpost', 'It becomes a haven and collects double.');
        return say('Build, trade or end your turn', 'You can do as much as your cards allow.');
    }
  }

  /* The places you may choose right now, for render.js to light up. The tutorial wants only some of them. */
  const targets = () => (state.lesson ? IT.Tutorial.narrow(open()) : open());
  function open() {
    if (sending || state.proposal || !myMove() || trouble()) return null;
    const spots = (kind, piece, ids) => (ids.length ? { kind, piece, ids, color: IT.SEATS[ME].color } : null);
    if (state.phase === 'setup') {
      return state.setup.need === 'outpost' ? spots('vertex', 'outpost', S.outpostSpots(state, ME))
        : spots('edge', 'road', topoOf(state).vertices[state.setup.vertex].edges.filter(e => state.roads[e] === undefined));
    }
    if (state.phase === 'raider') return spots('hex', 'raider', topoOf(state).hexes.map(h => h.id).filter(h => h !== state.raider));
    if (state.phase !== 'main') return null;
    if (mode === 'road') return spots('edge', 'road', S.roadSpots(state, ME));
    if (mode === 'outpost') return spots('vertex', 'outpost', S.outpostSpots(state, ME));
    if (mode === 'haven') return spots('vertex', 'haven', S.havenSpots(state, ME));
    return null;
  }

  /* ---- 2. Commands -------------------------------------------------------------------------- */

  const MOVES = ['roll', 'end', 'road', 'outpost', 'haven', 'card', 'trade', 'play'];
  const FOR_THE_HOST = { new: 'start another game', restart: 'restart this game', pause: 'pause this game' };

  /* Why is a command not possible now? null means go ahead. */
  function why(command) {
    if (ME < 0 && MOVES.includes(command.split(':')[0])) return 'You are looking on.';
    const [verb, arg] = command.split(':'), lesson = state.lesson ? IT.Tutorial.why(verb) : null;
    if (lesson) return lesson;
    if (verb === 'tutorial') return IT.Tutorial.blocked();
    if (guest() && FOR_THE_HOST[verb]) return `Only ${leader()}, the host, can ${FOR_THE_HOST[verb]}.`;
    if (!MOVES.includes(verb)) return null;
    if (state.phase === 'over') return 'The game is over.';
    if (trouble()) return trouble().reason;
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

  /* Returns whether the move was accepted. Online the host may still have to confirm it. Then the
   * glowing places go out at once, as a sign that the click has counted, and nothing else changes. */
  function act(action) {
    const { ok, pending, error } = game.act({ player: ME, ...action });
    if (pending) { sending = true; draw(); }
    if (error) refuse(error);         // an empty one only says that the last move is still on its way
    return ok;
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
    if (sending && MOVES.includes(verb)) return;
    switch (verb) {
      case 'roll': return act({ type: 'roll' });
      case 'end': return endTurn();
      case 'card': return act({ type: 'buyCard' });
      case 'road': case 'outpost': case 'haven':
        cameFrom = command;
        if (state.freeRoads > 0) return showPlaces();
        mode = mode === verb ? null : verb;
        IT.Audio.play('click');
        return update([]);
      case 'play':
        if (arg === 'surge') return IT.Dialogs.open('surge');
        mode = null;
        return act({ type: 'playCard', card: arg });
      case 'trade': mode = null; update([]); IT.Audio.playUI('click'); return IT.Dialogs.open('trade');
      case 'cancel': mode = null; IT.Audio.playUI('cancel'); return update([]);
      case 'new': IT.Audio.playUI('click'); return IT.Dialogs.open('new');
      case 'restart': IT.Audio.playUI('click'); return state.phase === 'over' ? game.restart() : IT.Dialogs.open('confirmRestart');
      case 'pause': IT.Audio.playUI(game.paused ? 'toggleOn' : 'toggleOff'); return pause();
      case 'zoom': return IT.Camera.step(arg);
      case 'slim': IT.Audio.playUI('click'); game.setSetting('slim', !game.settings.slim); return;
      case 'aim': return IT.Render.answer(arg === 'yes');
      case 'sound': {
        const next = !game.settings.sound;
        game.setSetting('sound', next);
        if (next) IT.Audio.playUI('toggleOn');
        return;
      }
      case 'log': IT.Audio.playUI('click'); return small.matches ? IT.Dialogs.open('log') : toggleLog();
      case 'goon': IT.Audio.playUI('click'); return IT.Room.goOn();
      case 'back': IT.Audio.playUI('click'); return IT.Room.back();
      case 'tutorial': IT.Audio.playUI('click'); return IT.Tutorial.start();
      case 'online': case 'rules': case 'settings': case 'audio': case 'menu': case 'result':
      case 'build': case 'cards': case 'hand': case 'players': case 'more':
        IT.Audio.playUI('click'); return IT.Dialogs.open(verb);
    }
  }

  /* Free roads are gone when the turn ends, and with them the card. So ask once. */
  function endTurn() {
    if (state.freeRoads > 0 && warned !== state.turn) {
      warned = state.turn;
      return toast(`You still have ${plural(state.freeRoads, 'free road')}. End the turn again to give ${state.freeRoads > 1 ? 'them' : 'it'} up.`, '', 'road');
    }
    mode = null;
    act({ type: 'endTurn' });
  }

  function pause() {
    if (state.phase === 'over') return refuse('The game is over.');
    game.setPaused(!game.paused);
    if (game.paused) focusOn(el('veil').querySelector('.btn')); else focusDashboard();
  }

  /* A glowing place on the map was chosen. */
  function pick({ kind, id }) {
    if (state.phase === 'setup') return act(kind === 'edge' ? { type: 'setupRoad', edge: id } : { type: 'setupOutpost', vertex: id });
    if (kind === 'hex') return act({ type: 'moveRaider', hex: id });
    const piece = mode, type = { road: 'buildRoad', outpost: 'buildOutpost', haven: 'buildHaven' }[piece];
    if (!type) return;
    mode = null;                      // one piece per press, so nothing is built by accident
    if (!act(kind === 'edge' ? { type, edge: id } : { type, vertex: id })) mode = piece;
  }

  /* ---- 3. Drawing helpers --------------------------------------------------------------------- */

  const drawn = new WeakMap();
  /* Replace a panel's contents only when they changed, keeping keyboard focus and scrolling. */
  function setHTML(box, html) {
    if (drawn.get(box) === html) return;
    if (small.matches) return patch(box, html);
    const active = box.contains(document.activeElement) ? document.activeElement : null;
    const command = active && active.dataset.do, explained = active && tipOwner === active;
    const row = box.querySelector('.dev-row'), left = row ? row.scrollLeft : 0;
    box.innerHTML = html;
    drawn.set(box, html);
    const again = box.querySelector('.dev-row');
    if (again) again.scrollLeft = left;
    if (!active) return;
    const same = command && box.querySelector(`[data-do="${command}"]`);
    if (!same) strayed = true; else quietly(() => same.focus({ preventScroll: true }));
    if (same && explained) showTip(same);
  }

  /* The same for a small screen, but what has not changed is not even touched. Rivals move at any time, and an
   * iPhone forgets a tap if the button under the finger has been drawn anew before the finger is lifted. */
  function patch(box, html) {
    const fresh = document.createElement('div'), had = box.contains(document.activeElement);
    fresh.innerHTML = html;
    IT.Dialogs.parts.morph(box, fresh);
    drawn.set(box, html);
    if (had && !box.contains(document.activeElement)) strayed = true;
    if (tipOwner && box.contains(tipOwner)) showTip(tipOwner);      // its words may be others now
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

  /* ---- 4. Top bar ------------------------------------------------------------------------------- */

  const people = () => room.seats.filter(s => s.kind === 'human').length;

  function drawTools() {
    const { sound } = game.settings;
    const tool = (command, icon, text, tip, extra = '') => `<button class="btn quiet"${button(command, tip)}${extra}>${svg(icon)}<span>${text}</span></button>`;
    const friends = !room ? tool('online', 'people', 'Play Online', 'Play with friends: open a room, or join one with its code')
      : `<button class="btn quiet in-room"${button('online', `You are in room ${room.code}. Open it to see who is here, or to leave`,
        `Room ${room.code}, ${plural(people(), 'player')} here`)}>${svg('people')}<b>${escape(room.code || 'Room')}</b><i>${people()}</i></button>`;
    const speaker = tool('sound', sound ? 'sound' : 'mute', 'Sound', sound ? 'Sound is on' : 'Sound is off', ` aria-pressed="${sound}"`);
    if (small.matches) return setHTML(el('tools'), friends + speaker + tool('more', 'menu', 'More', 'Pause, new game, rules and settings'));
    setHTML(el('tools'), friends + menuItems().map(item => tool(...item)).join('') + speaker);
  }

  /* [command, icon, text, tip] of everything about the game as a whole. */
  function menuItems() {
    const all = online() ? ' for everyone' : '';
    return [
      ['new', 'plus', 'New Game', online() ? 'Back to the waiting room, for another game' : 'Choose players, island and rules'],
      ['restart', 'restart', 'Restart', `Start again on this same island${all}`],
      game.paused ? ['pause', 'play', 'Resume', `Carry on playing${keyHint('P')}`] : ['pause', 'pause', 'Pause', `Stop the game for a while${all}${keyHint('P')}`],
      ['rules', 'rules', 'Rules', 'How to play'],
      ['settings', 'settings', 'Settings', 'Difficulty, pace, sound and keys']
    ];
  }

  /* ---- 5. Over the map ------------------------------------------------------------------------------ */

  function drawBoardTexts() {
    const { title, hint } = prompt(), over = state.phase === 'over', stop = trouble();
    setHTML(el('prompt-title'), escape(title));
    setHTML(el('prompt-hint'), escape(hint));
    const pill = el('turn-pill'), id = over ? state.winner : state.current;
    pill.style.setProperty('--pc', IT.SEATS[id].color);
    setHTML(pill, over ? 'Game over' : (id === ME ? 'Your' : `<span>${escape(nameOf(id))}</span>’s`) + ' turn' +
      (state.phase === 'setup' ? ', landing' : ', round ' + Math.ceil(state.turn / state.players.length)) + clock());
    setHTML(el('prompt-clock'), clock());
    setHTML(el('goal'), `First to ${state.limits.goal} points wins the island`);
    document.title = (myMove() && !stop ? title + ' | ' : '') + IT.NAME;
    el('veil').hidden = !stop;
    setHTML(el('veil'), !stop ? '' : `<h2>${escape(stop.title)}</h2><p>${escape(stop.text)}</p>` +
      (stop.until > Date.now() ? `<b class="wait-clock" role="timer" aria-label="Time that is left">${timeLeft(stop.until - Date.now())}</b>` : '') +
      (stop.button ? `<button class="btn" type="button" data-do="${stop.button[0]}">${svg(stop.button[1])}${stop.button[2]}</button>` : ''));
  }

  /* How long somebody still has, from clock.js. On a small screen it stands beside the headline, and dialogs that cover both
   * have one of their own, for `seat` alone. It ticks by itself: see tick(). */
  const SHORT = 10000;
  const timeLeft = ms => { const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function clock(seat) {
    const time = IT.Clock.info();
    if (!time || state.phase === 'over' || (seat !== undefined && time.seat !== seat)) return '';
    const who = time.seat === ME ? 'you have' : nameOf(time.seat) + ' has';
    return `<b class="turn-clock${time.left <= SHORT ? ' short' : ''}" data-seat="${time.seat}" data-tip="${escape('The time that ' + who + ' left')}" aria-hidden="true">${timeLeft(time.left)}</b>` +
      (seat === undefined ? '' : `<span class="sr-only" role="status">${hurried ? HURRY : ''}</span>`);
  }

  const HURRY = 'Ten seconds left.';
  let hurried = false;                // has that been said in this turn?
  function tick() {
    const time = IT.Clock.info(), shown = [...document.querySelectorAll('.turn-clock')], wait = state && document.querySelector('.wait-clock');
    if (wait) drawBoardTexts();
    if (!time || time.seat !== ME || time.left > SHORT) hurried = false;
    else if (!hurried && time.total > SHORT) {
      hurried = true;
      if (!IT.Dialogs.isOpen()) speak(HURRY);
      for (const line of document.querySelectorAll('.turn-clock + [role="status"]')) line.textContent = HURRY;
    }
    if (!state || !!time !== shown.length > 0 || shown.some(node => +node.dataset.seat !== time.seat)) { if (state) drawBoardTexts(); return; }
    for (const node of shown) {
      node.textContent = timeLeft(time.left);
      node.classList.toggle('short', time.left <= SHORT);
    }
  }

  const mark = (icon, tip, look = '') => `<span class="mark ${look}" data-tip="${tip}">${svg(icon)}<span class="sr-only">${tip}</span></span>`;
  /* Online: who is no longer at the table, and who was never a person. */
  function absence(p) {
    const seat = seatOf(p.id);
    if (!online() || p.id === ME) return '';
    return seat.away ? 'Away. The computer plays for them'
      : seat.kind === 'human' && !seat.connected ? 'Their line has dropped. They may be back in a moment' : '';
  }
  function presence(p) {
    const gone = absence(p);
    if (gone) return mark('away', gone, 'bad');
    return !online() || p.human || p.id === ME ? '' : mark('computer', 'Computer player');
  }

  /* Lies over something that is no button by itself, and makes one of it. */
  const cover = (command, tip, label) => `<button class="cover"${button(command, tip, label)}></button>`;

  function drawPlaques() {
    const over = state.phase === 'over', waiting = online() && !trouble() ? S.waitingOn(state) : [];
    el('plaques').classList.toggle('many', state.players.length > 4);
    setHTML(el('plaques'), state.players.map(p => {
      const you = p.id === ME, s = S.score(state, p.id), points = you || over ? s.total : s.visible, road = S.roadLength(state, p.id);
      const stat = (icon, n, tip, award, key) => `<li data-tip="${tip}"${key ? ` data-award="${key}"` : ''}${award ? ' class="holds-award"' : ''}>${svg(icon)}<span class="sr-only">${tip}: </span>${n}</li>`;
      return `
      <li class="plaque${state.current === p.id && !over ? ' is-active' : ''}${waiting.includes(p.id) && !you ? ' is-thinking' : ''}" style="--pc:${IT.SEATS[p.id].color}">
        <span class="plaque-crest">${svg('outpost')}</span>
        <b class="plaque-name${nameOf(p.id).length > 9 ? ' long' : ''}"${nameOf(p.id).length > 9 ? ` data-tip="${escape(nameOf(p.id))}"` : ''}><span>${escape(nameOf(p.id))}</span><span class="marks">${S.isGuarded(state, p.id) ? mark('shield', 'Raider Guard is active', 'guard') : ''}${presence(p)}</span></b>
        <span class="plaque-points" data-tip="Victory points${you || over ? '' : ' that everyone can see'}">${svg('star')}<span class="sr-only">Points: </span>${points}</span>
        <ul class="plaque-stats">${
          stat('hand', S.handSize(p), 'Resource cards in hand')}${
          stat('card', p.cards.length, 'Development cards held')}${
          stat('link', p.links, 'Trade links' + (s.network ? ', the largest trading network' : ''), s.network, 'network')}${
          stat('route', road, 'Longest road' + (s.road ? ', the longest of all' : ''), s.road, 'road')}</ul>${
          small.matches ? cover('players', 'Everything about the players', `${nameOf(p.id)}: more about the players`) : ''}
      </li>`;
    }).join(''));
  }

  const LOG_ICON = { roll: 'dice', gain: 'hand', build: 'outpost', raider: 'raider', trade: 'trade', card: 'card', award: 'star' };
  const logColor = e => (e.player === null ? '#b9ad95' : IT.SEATS[e.player].color);
  const roundOf = e => Math.ceil(e.turn / state.players.length);

  /* The log from the newest move back to the oldest. What one move led to stays with it, in the order
   * in which one tells it: who rolled, what you got for it, and then the others. */
  function moves() {
    const all = [];
    for (const e of state.log) {
      const last = all[all.length - 1], rolled = last && last[0].kind === 'roll';
      const follows = last && last[0].turn === e.turn && (e.kind === 'gain' || e.kind === 'award' || (e.kind === 'info' && rolled));
      if (follows) last.push(e); else all.push([e]);
    }
    const order = e => (e.kind === 'gain' ? (e.player === ME ? 1 : 2) : e.kind === 'award' ? 3 : 0);
    return all.reverse().map(move => move.sort((a, b) => order(a) - order(b)));
  }

  const entry = e => `<li style="--pc:${logColor(e)}">${LOG_ICON[e.kind] ? svg(LOG_ICON[e.kind]) : ''}${escape(e.text)}</li>`;
  function drawLog() {
    setHTML(el('log-list'), moves().slice(0, 8).flatMap((move, i) => move.map(e => (i ? entry(e) : entry(e).replace('<li', '<li class="new"')))).join(''));
    if (!el('log-full').hidden) setHTML(el('log-full'), rounds());
  }

  /* All of it, a heading for each round and then what happened in it. */
  function rounds() {
    const found = new Map();
    for (const move of moves()) found.set(roundOf(move[0]), (found.get(roundOf(move[0])) || '') + move.map(entry).join(''));
    return [...found].map(([n, html]) => `<h3>${n ? 'Round ' + n : 'Landing'}</h3><ol>${html}</ol>`).join('');
  }

  function toggleLog(open = el('log-full').hidden) {
    el('log-full').hidden = !open;
    el('log-more').setAttribute('aria-expanded', open);
    el('log-more').textContent = open ? 'Close' : 'Show all';
    drawLog();
  }

  /* The map shows at a glance what is yours. This says the same in words, for a screen reader. */
  function drawHoldings() {
    const mine = Object.keys(state.buildings).map(Number).filter(v => state.buildings[v].player === ME);
    const roads = Object.keys(state.roads).map(Number).filter(e => state.roads[e] === ME);
    const items = [...mine.map(v => IT.Render.describe(state, state.buildings[v].type, v)), ...roads.map(e => IT.Render.describe(state, 'road', e))];
    setHTML(el('holdings'), '<h3>Your buildings and roads</h3>' + (items.length ? `<ul>${items.map(text => `<li>${escape(text)}</li>`).join('')}</ul>` : '<p>None yet.</p>'));
  }

  /* ---- 6. Dashboard ------------------------------------------------------------------------------------- */

  const pile = n => Math.max(0, Math.min(3, n - 1));   // card edges visible under the top card

  const resCard = (r, n) => `
    <li class="res-card${n ? (n > 9 ? ' many' : '') : ' empty'}" data-pile="${pile(n)}" data-res="${r}" style="--rc:${IT.RES_INFO[r].color}" data-tip="${IT.RES_INFO[r].from} pay ${low(r)}">
      <span class="res-pic">${svg(r)}</span><b class="res-num">${n}</b><span class="res-name">${IT.RES_INFO[r].name}</span>
    </li>`;

  const BUILDS = {
    road: { colour: 'jungle', label: 'Build Road', html: '<span class="opt">Build </span>Road', tip: 'A road joins your own road, outpost or haven. Five in a row can earn the longest road.' },
    outpost: { colour: 'clay', label: 'Build Outpost', html: '<span class="opt">Build </span>Outpost', tip: 'An outpost goes on your road, at least two paths from any other building. Worth 1 point.' },
    haven: { colour: 'plum', label: 'Upgrade Outpost', html: 'Upgrade<span class="opt"> Outpost</span>', tip: 'Turns one of your outposts into a haven. Collects double and is worth 2 points.' },
    card: { colour: '', label: 'Buy Card', tip: 'Draw a development card. You can play it from your next turn.' }
  };

  function marketText() {
    const rates = IT.RESOURCES.map(r => S.marketRate(state, ME, r)), best = Math.min(...rates);
    return best === Math.max(...rates) ? `Market rate ${best} for 1` : `Market from ${best} for 1`;
  }

  const TRADE_TIP = 'Swap cards with the market or with your rivals. Trading earns trade links.';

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
  const piles = me => Object.keys(IT.CARDS).filter(t => me.cards.some(c => c.type === t)).map(type => {
    const held = me.cards.filter(c => c.type === type), counts = type === 'cache';
    return { type, info: IT.CARDS[type], n: held.length, counts, fresh: !counts && held.every(c => c.turn >= state.turn) };
  });
  function devCards(me) {
    return piles(me).map(({ type, info, n, counts, fresh }) => {
      const label = counts ? `Counts ${plural(n, 'point')}` : fresh ? 'Play next turn' : 'Play';
      return `
      <li><button class="dev-card${counts ? ' counts' : fresh ? ' wait' : ''}" data-card="${type}" data-pile="${pile(n)}"${button('play:' + type, info.text, `${info.name}${n > 1 ? ', ' + n + ' cards' : ''}. ${info.text}`)}>
        ${card(type)}<b class="dev-name">${info.name}</b><span class="dev-text">${info.short}</span>
        <span class="dev-state">${label}</span>${n > 1 ? `<span class="dev-count">x${n}</span>` : ''}
      </button></li>`;
    }).join('');
  }

  /* An award: how far you are, and what it takes. While nobody holds it, pegs count the way there.
   * A slim panel has no room for that and shows "2/5" instead. */
  const awardLine = ({ icon, name, n, held, goal, track, who, rule, key }) =>
    `<p class="stat" data-award="${key}" data-tip="${escape(who + '|' + rule)}">${svg(icon)}${name} <b>${n}</b>${held === ME ? '' : `<span class="of" aria-hidden="true">/${goal}</span>`}<span class="track" aria-hidden="true">${track}</span><span class="sr-only">${escape(who)}</span></p>`;
  function award(icon, name, unit, n, held, best, least, rule, marks, key) {
    const rival = held !== null && held !== ME, goal = rival ? best + 1 : least;
    const pegs = Array.from({ length: least }, (_, i) => i + 1).map(i => {
      const mark = i === least ? '+2' : marks[i] || '';
      return `<i class="${mark ? 'goal ' : ''}${i <= n ? 'on' : ''}">${mark}</i>`;
    }).join('');
    const track = held === ME ? '<i class="goal on">+2</i>' : rival ? `<i class="goal">+2<span class="at"> at ${goal}</span></i>` : pegs;
    const who = held === ME ? 'You hold this award, which is worth 2 points.'
      : rival ? `${nameOf(held)} holds this award with ${best}, so you need ${goal}. It is worth 2 points.`
        : `The first to have ${least} ${unit} gets 2 points, and keeps them until somebody has more.`;
    return { icon, name, n, held, goal, track, who, rule, key };
  }
  const awards = () => [
    award('route', 'Longest road', 'roads in a row', S.roadLength(state, ME), state.longestRoad.player, state.longestRoad.length, IT.LONGEST_ROAD_MIN,
      'Your longest unbroken line of roads.', {}, 'road'),
    award('link', 'Trade links', 'trade links', state.players[ME].links, state.network.player, state.network.links, IT.NETWORK_MIN,
      `The first market trade and the first trade with each rival in a turn add a link. ${IT.LINKS_FOR_RATE} links improve your market rate.`, { [IT.LINKS_FOR_RATE]: '3:1' }, 'network')
  ];

  /* Dice, Roll Dice and End Turn. */
  function turnPanel() {
    const over = state.phase === 'over', rollNext = !why('roll'), rolled = state.dice ? state.dice[0] + state.dice[1] : 0;
    const roll = state.log.findLast(e => e.kind === 'roll'), roller = roll ? `<span>${escape(nameOf(roll.player))}</span> rolled ` : 'Last roll was ';
    const diceMarkup = (state.dice || [5, 2]).map(n => `<span class="die-slot"><span class="die-shadow" aria-hidden="true"></span>${die(n)}</span>`).join('');
    return `
      <section class="dash-turn" aria-label="Turn">
        <div class="dash-title"><h3>Turn</h3><p class="rolled">${rolled ? roller + rolled : 'No rolls yet'}</p></div>
        <div class="turn-row">
          <span class="dice${rollNext ? ' ready' : ''}" role="img" aria-label="${rolled ? 'Dice show ' + state.dice.join(' and ') : 'Dice'}">${diceMarkup}</span>
          ${over ? `
          <button class="btn next" type="button" data-do="result">${svg('star')}Results</button>
          <button class="btn clay"${button('new', 'Play again')}>${svg('plus')}New Game</button>` : `
          <button class="btn${rollNext ? ' next' : ''}"${button('roll', 'Roll two dice to start your turn' + keyHint('R'))}>${svg('dice')}Roll Dice</button>
          <button class="btn coral"${button('end', 'Pass the dice to the next player' + keyHint('E'))}>${svg('endturn')}End Turn</button>`}
        </div>
      </section>`;
  }

  const buildButtons = me => {
    const left = S.piecesLeft(state, ME);
    return `${buildButton('road', me.hand, left.road)}${buildButton('outpost', me.hand, left.outpost)}
          ${buildButton('haven', me.hand, left.haven)}${buildButton('card', me.hand, state.deck.length)}`;
  };
  const resCards = me => `<ul class="res-cards">${IT.RESOURCES.map(r => resCard(r, me.hand[r])).join('')}</ul>`;
  /* Would a 7 cost you half of your hand now? */
  const atRisk = () => S.handSize(state.players[ME]) > IT.HAND_LIMIT && !S.isGuarded(state, ME);

  /* For somebody who looks on: no cards and nothing to build, but who is ahead, and the way to the room. */
  const gallery = () => `<div class="dash-body gallery"><header class="dash-head"><span class="gallery-eye">${svg('eye')}</span><div class="who"><h2>You are looking on</h2><p>${escape(prompt().title)}</p></div></header>
      <p class="gallery-words">You see what everybody at the table can see. Hands and hidden cards stay secret until the game is over.</p>
      <ol class="gallery-score">${state.players.map(p => [p, S.score(state, p.id).visible]).sort((a, b) => b[1] - a[1]).map(([p, points]) => `<li><span class="seat" style="--pc:${IT.SEATS[p.id].color}">${svg('outpost')}</span><b>${escape(p.name)}</b><span>${plural(points, 'point')}</span></li>`).join('')}</ol>
      <button class="btn jungle"${button('online', 'The room: talk, take a seat or leave')}>${svg('people')}Open the Room</button></div>`;

  function drawDashboard(places) {
    const { slim } = game.settings;
    el('dashboard').parentNode.classList.toggle('is-slim', slim && ME >= 0);
    if (ME < 0) return setHTML(el('dashboard'), gallery());
    if (small.matches) return setHTML(el('dashboard'), dock(places));
    const me = state.players[ME], hand = S.handSize(me), yours = state.current === ME;
    const beforeRoll = state.phase === 'roll' || state.resumePhase === 'roll';
    const handText = atRisk()
      ? `<p class="hand-size over" data-tip="When a 7 is rolled, anyone with more than ${IT.HAND_LIMIT} cards loses half">${svg('hand')}${hand} cards: a 7 costs you half</p>`
      : `<p class="hand-size">${svg('hand')}${plural(hand, 'card')}</p>`;

    setHTML(el('dashboard'), `<div class="dash-body">
      <header class="dash-head">
        <span class="seat" style="--pc:${IT.SEATS[ME].color}">${svg('outpost')}</span>
        <div class="who"><h2>You</h2><p>${escape(prompt().title)}</p></div>
        <p class="vp" data-tip="Outposts 1, havens 2, longest road 2, largest trading network 2, Hidden Cache 1"><b>${S.score(state, ME).total}</b> <span>/ ${state.limits.goal}</span> <small>points</small></p>
        <button class="dash-fold"${button('slim', slim ? 'Show the cards with their words' : 'A narrow dashboard, and more room for the map', slim ? 'Wide dashboard' : 'Narrow dashboard')} aria-pressed="${slim}">${svg('fold')}</button>
      </header>
      <section class="tray res-tray" aria-label="Resources">
        <div class="dash-title"><h3>Resources</h3>${handText}</div>
        ${resCards(me)}
      </section>
      <section class="dash-build" aria-label="Build and trade">
        <div class="dash-title"><h3>Build and trade</h3>${beforeRoll && yours ? '<p>After you roll</p>' : ''}</div>
        <div class="build-grid" style="--pc:${IT.SEATS[ME].color}">
          ${buildButtons(me)}
          <button class="btn build wide deep2"${button('trade', TRADE_TIP)}>
            <span class="bay">${svg('trade')}</span><b class="build-name">Trade</b>
            <span class="cost"><span>${marketText()}</span></span>
          </button>
        </div>
      </section>
      <section class="dash-dev" aria-label="Development cards">
        <div class="dash-title"><h3>Development cards</h3><p>${state.cardPlayed && yours ? 'One played this turn' : 'Play one per turn'}</p></div>
        ${me.cards.length ? `<ul class="dev-row">${devCards(me)}</ul>`
          : `<p class="dev-empty">${svg('card')}<span><b>No cards yet</b>Buy one for a surprise: free roads, extra resources or a secret point.</span></p>`}
      </section>${turnPanel()}
      <section class="dash-stats" aria-label="Awards">
        ${awards().map(awardLine).join('\n        ')}
      </section>
    </div>`);
  }

  /* The dock of a small screen: the hand, the way into the sheets, and the turn buttons, always in the same places.
   * While a place has to be chosen on the map, it says so where the tabs are. There are build buttons as well.
   * styles.css shows them where they fit, and then not the tab that leads to the others. */
  function dock(places) {
    const me = state.players[ME], hand = S.handSize(me), over = atRisk(), lose = Math.floor(hand / 2);
    const held = IT.RESOURCES.filter(r => me.hand[r]).map(r => me.hand[r] + ' ' + low(r));
    const size = over ? `${hand} cards: a 7 costs you ${lose}` : plural(hand, 'card');
    return `<div class="dock">
      <section class="tray res-tray" aria-label="Resources">
        <div class="dash-title"><h3>Resources</h3><p class="hand-size${over ? ' over' : ''}">${svg(over ? 'raider' : 'hand')}<b aria-hidden="true">${over ? '−' + lose : hand}</b><span>${size}</span></p></div>
        ${resCards(me)}
        ${cover('hand', 'Your resources, and how close you are to an award', `Your hand: ${held.length ? list.format(held) : 'no cards'}. More about it.`)}
      </section>
      <div class="build-grid" role="group" aria-label="Build" style="--pc:${IT.SEATS[ME].color}">
        ${buildButtons(me)}
      </div>
      ${places ? placing(places) : tabs(me)}${turnPanel()}
    </div>`;
  }

  /* Build and Cards say how much is waiting behind them. In gold: there is something you can do with it now. */
  function tabs(me) {
    const tab = (command, icon, word, tip, label, count = '', now = false) => `<button class="tab"${button(command, tip, label)}>${svg(icon)}<b>${word}</b>${
      count ? `<i class="badge${now ? ' now' : ''}">${count}</i>` : ''}</button>`;
    const pieces = Object.keys(BUILDS), open = pieces.filter(piece => !why(piece)).length;
    const pays = pieces.filter(piece => S.canAfford(me, IT.COSTS[piece])).length;
    const ready = piles(me).some(({ type }) => !why('play:' + type)), n = me.cards.length;
    return `<nav class="tabs" aria-label="Build, trade and look up">
      ${tab('build', 'build', 'Build', 'Roads, outposts, havens and cards, and what they cost',
        open ? `Build. You can build ${plural(open, 'thing')} now.` : pays ? `Build. Your cards pay for ${plural(pays, 'thing')}.` : 'Build. Your cards pay for nothing yet.', open || pays, open > 0)}
      ${tab('trade', 'trade', 'Trade', TRADE_TIP)}
      ${tab('cards', 'card', 'Cards', 'Your development cards', `Development cards: ${n || 'none'}.${ready ? ' You can play one now.' : ''}`, n, ready)}
      ${tab('log', 'log', 'Log', 'Everything that has happened, newest first', 'Game log')}
    </nav>`;
  }

  function placing({ piece }) {
    return `<div class="placing" style="--pc:${IT.SEATS[ME].color}">${svg(piece)}<p>${escape(prompt().hint)}</p>${
      mode && !state.freeRoads ? '<button class="btn quiet" type="button" data-do="cancel">Cancel</button>' : ''}</div>`;
  }

  /* ---- 7. Where the keyboard is --------------------------------------------------------------------------- */

  let keyboard = false;               // was the last thing touched a key, rather than the pointer?
  let press = null;                   // where the pointer went down last: { x, y, time, finger }
  let strayed = false;                // what had the focus is gone
  let cameFrom = null;                // the build button that sent you to the map
  let task = '';                      // what you are asked to do: the piece to place, or the phase

  /* The focus is marked and explained for the keyboard, not for a pointer. styles.css knows from .by-pointer. */
  function touched(key) { keyboard = key; document.documentElement.classList.toggle('by-pointer', !key); }
  const marked = node => node.matches(':root:not(.by-pointer) :focus-visible');

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  /* Phones, tablets held upright, and windows that are small or zoomed: the game is one screen like an app, which
   * never scrolls. styles.css says the same, and where everything lies. It needs no help when a phone is turned. */
  const small = matchMedia('(max-width: 999px), (max-height: 520px)');

  /* What lies on the map beside a mat has a place of its own on a small screen, so that nothing covers the island. */
  function arrange() {
    const map = document.querySelector('.board-panel'), at = document.activeElement;
    const [prompt, players, news] = ['.prompt', '.plaques', '.log-strip'].map(q => document.querySelector(q));
    if (small.matches) map.before(players, prompt, news);
    else {
      el('turn-pill').before(prompt);
      el('turn-pill').after(players, news);
    }
    if (at !== document.activeElement && at.isConnected) focusOn(at);
  }

  /* Put the focus somewhere without opening a tooltip there. Only the keyboard makes the page follow. */
  const focusOn = node => node && quietly(() => node.focus({ preventScroll: !keyboard }));
  function quietly(move) { muted = true; move(); muted = false; }

  /* Back from the map: to the button that led there. Otherwise to what comes next. */
  function focusDashboard() {
    const find = command => [...document.querySelectorAll(`.dashboard [data-do="${command}"]`)].find(b => b.getClientRects().length);
    const open = ['roll', 'end', 'result'].map(find).find(b => b && !b.hasAttribute('aria-disabled'));
    const origin = cameFrom && (find(cameFrom) || find('build'));      // where that button is in a sheet, its tab
    cameFrom = null;
    focusOn(origin || open || find('roll') || find('result'));
  }
  const focusMap = () => focusOn(el('board-map').querySelector('.pick[tabindex="0"]'));

  /* In a low window the map may be out of sight when a place has to be chosen on it. */
  function showPlaces() {
    const box = document.querySelector('.board-panel'), { top, bottom } = box.getBoundingClientRect();
    if (top < -40 || bottom > innerHeight + 40) {
      box.scrollIntoView({ block: 'start', behavior: keyboard || calm.matches ? 'auto' : 'smooth' });
    }
    if (keyboard) focusMap();
  }

  /* After every move: is there something new for you to do? Then bring it into view and take the
   * keyboard there, unless it is busy elsewhere, say in the log. */
  function follow(places) {
    const before = task, lost = strayed, at = document.activeElement;
    task = places ? places.piece : myMove() && !trouble() ? state.phase : '';
    strayed = false;
    if (IT.Dialogs.isOpen()) return;
    const playing = at === document.body || at.closest('.board-map, .dashboard');
    if (places && task !== before) {
      toggleLog(false);               // it would cover some of the places
      showPlaces();
    } else if (lost || (keyboard && playing && task && task !== before)) {
      if (places) focusMap(); else focusDashboard();
    }
    if (!places) cameFrom = null;
  }

  /* ---- 8. Tooltip: one floating label for the whole page ---------------------------------------------------- */

  let tipOwner = null, tipTimer = null;
  let muted = false;                  // while the page itself moves the focus
  let pressed = null;                 // the last click, { command, x, y }. That tooltip has been read
  const HOLD_MS = 500;                // a button held for so long explains itself
  let holding = null, held = false;   // the wait for that, and whether it is over

  /* Where a thing is. Of a tile that was zoomed in, only what shows in the board counts. */
  function inSight(owner) {
    const { left, right, top, bottom } = owner.getBoundingClientRect(), map = owner.closest('.board-map');
    const edge = map ? map.parentNode.getBoundingClientRect() : { left, right, top, bottom };
    const at = { left: Math.max(left, edge.left), right: Math.min(right, edge.right), top: Math.max(top, edge.top), bottom: Math.min(bottom, edge.bottom) };
    return { ...at, width: at.right - at.left };
  }

  function showTip(owner) {
    const tip = el('float-tip'), parts = owner.dataset.tip.split('|');
    clearTimeout(tipTimer);
    tipOwner = owner;
    tip.innerHTML = parts.length > 1 ? `<b>${escape(parts[0])}</b>${escape(parts[1])}` : escape(parts[0]);
    tip.hidden = false;
    const at = inSight(owner), box = tip.getBoundingClientRect();
    const middle = at.left + at.width / 2, x = Math.max(8, Math.min(innerWidth - box.width - 8, middle - box.width / 2));
    // Above a port on the south coast would be the corners that lead to it. So that one has it below, or else beside it.
    const low = owner.dataset.tipLow !== undefined, below = (low || at.top - box.height - 10 < 0) && at.bottom + box.height + 10 < innerHeight;
    tip.classList.toggle('below', below);
    tip.style.left = x + 'px';
    tip.style.top = (below ? at.bottom + 9 : Math.max(8, at.top - box.height - 9)) + 'px';
    tip.classList.toggle('beside', low && !below && at.left > box.width + 20);
    if (tip.matches('.beside')) { tip.style.left = at.left - box.width - 12 + 'px'; tip.style.top = Math.min(innerHeight - 8, at.bottom) - box.height + 'px'; }
    tip.style.setProperty('--x', Math.max(12, Math.min(box.width - 12, middle - x)) + 'px');
  }
  function hideTip() { clearTimeout(tipTimer); tipOwner = null; el('float-tip').hidden = true; }

  function wireTips() {
    const ownerOf = target => target.closest && target.closest('[data-tip]');
    document.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      const owner = ownerOf(e.target);
      // After a click the button is drawn anew under the pointer. That does not count as pointing at it.
      if (pressed && (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 2 || (owner && owner.dataset.do === pressed.command))) return;
      pressed = null;
      if (owner && owner !== tipOwner) showTip(owner); else if (!owner && tipOwner) hideTip();
    });
    /* A finger cannot hover. So a tap shows the tooltip for a while, except on buttons, which do something. A button
     * shows its tooltip when it is held, and then does nothing when it is let go: see onAnyClick. A finger that
     * moves wants something else, such as another part of the map. */
    const strayedFrom = e => !press || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12;
    document.addEventListener('pointerdown', e => {
      const owner = e.pointerType === 'touch' && e.isPrimary && ownerOf(e.target);
      clearTimeout(holding);
      held = false;
      if (owner && owner.closest('button')) holding = setTimeout(() => { held = true; showTip(owner); }, HOLD_MS);
    });
    document.addEventListener('pointermove', e => { if (!held && strayedFrom(e)) clearTimeout(holding); });
    document.addEventListener('pointercancel', () => clearTimeout(holding));
    document.addEventListener('pointerup', e => {
      if (e.pointerType !== 'touch') return;
      const owner = ownerOf(e.target);
      clearTimeout(holding);
      if (!held && (!owner || e.defaultPrevented || owner.closest('button, .pick') || strayedFrom(e))) return hideTip();
      if (!held) showTip(owner);
      clearTimeout(tipTimer);
      tipTimer = setTimeout(hideTip, 3500);
    });
    document.addEventListener('focusin', e => {
      const owner = ownerOf(e.target);
      if (owner && !muted && marked(e.target)) showTip(owner); else if (!held) hideTip();      // a held button gets the focus when it is let go
    });
    document.addEventListener('focusout', e => { if (tipOwner && tipOwner === ownerOf(e.target)) hideTip(); });
    document.addEventListener('scroll', hideTip, true);
    addEventListener('resize', hideTip);
  }

  /* A browser has its own ideas about fingers: a menu for whatever is held, and a zoom with two of them, which Safari
   * offers even where styles.css says no. Neither is of any use in a game that fits on the screen. */
  function wireFingers() {
    document.addEventListener('contextmenu', e => {
      if (press && press.finger && e.target.closest('.game-screen')) e.preventDefault();
    });
    document.addEventListener('touchstart', () => {}, { passive: true });      // without one, Safari never shows :active
    document.addEventListener('gesturestart', e => { if (small.matches) e.preventDefault(); }, { passive: false });
  }

  /* ---- 9. News: toasts, sounds and what a screen reader says ---------------------------------------------------- */

  let lastEntry = null;               // the newest log entry that has been told
  let lastAsked = '';                 // the last thing you were asked to do, aloud

  /* Lines are added one by one, so that each is read and none twice. */
  function speak(text) {
    const live = el('live'), line = document.createElement('p');
    line.textContent = text;
    live.append(line);
    while (live.children.length > 5) live.firstChild.remove();
  }

  /* silent: a screen reader hears about it anyway, from the log. */
  function toast(text, kind, icon, silent) {
    const box = el('toasts'), note = document.createElement('div');
    note.className = 'toast ' + (kind || '');
    note.innerHTML = (icon ? svg(icon) : '') + `<span>${escape(text)}</span>`;
    for (const old of [...box.children]) if (old.textContent === note.textContent) old.remove();
    box.append(note);
    while (box.children.length > 3) box.firstChild.remove();
    if (!silent) speak(text);
    setTimeout(() => note.remove(), kind === 'bad' ? 3000 : 4200);
  }

  /* News worth interrupting for: things that happen to you, or to the awards. */
  function tell(events) {
    // Online the entries are copies, so go by their numbers, which only ever rise.
    const fresh = state.log.slice(state.log.findLastIndex(e => e === lastEntry || (lastEntry && e.id <= lastEntry.id)) + 1);
    lastEntry = state.log[state.log.length - 1] || null;
    const told = word => fresh.some(e => e.text.includes(word));
    for (const e of events) {
      const loot = e.res && '1 ' + low(e.res);
      if (e.type === 'steal' && e.victim === ME) toast(`${nameOf(e.player)} took ${loot} from you`, 'bad', 'raider', told(loot));
      if (e.type === 'steal' && e.player === ME) toast(`You took ${loot} from ${nameOf(e.victim)}`, 'good', e.res, told(loot));
      const port = e.type === 'build' && e.piece === 'outpost' && e.player === ME && IT.PortArt.opened(state, e.vertex);
      if (port) toast(port, 'good', 'trade');
      if (e.type === 'buyCard' && e.player === ME) toast('You drew ' + IT.CARDS[e.card].name, 'good', 'card');
      if (e.type === 'raiderRoll') toast('A 7! The raider is on the move', '', 'raider', true);
      if (e.type === 'trade' && e.with === ME) toast('You traded with ' + nameOf(e.player), 'good', 'trade', true);
      if (e.type === 'trade' && agreedWith === e.player && e.with !== ME) {
        toast(`${nameOf(e.player)} traded with ${e.with === undefined ? 'the market' : nameOf(e.with)} instead`, '', 'trade', true);
      }
    }
    for (const e of fresh) if (e.kind === 'award' && state.phase !== 'over') toast(e.text, e.player === ME ? 'good' : '', 'star', true);
    if (fresh.length) speak(fresh.map(e => e.text).join(' '));
    return fresh;
  }

  /* Say aloud what is asked of you, when that has changed. A dialog speaks for itself. */
  function ask() {
    const { title } = prompt(), stop = trouble(), yours = state.phase !== 'over' && state.current === ME && state.phase === 'roll';
    const asked = myMove() || stop ? title : '';
    if (asked && asked !== lastAsked && !IT.Dialogs.isOpen()) speak((yours && !stop ? 'Your turn. ' : '') + title + (/\w$/.test(title) ? '.' : ''));
    lastAsked = asked;
  }

  function playSounds(events, action, freshLog) {
    IT.Audio.playEvents(events, { state, me: ME, action, freshLog });
  }

  let lastSnap = null;
  const fxTimers = new WeakMap();

  function snapOf() {
    const me = state.players[ME];
    return {
      seat: ME,
      current: state.current,
      phase: state.phase,
      vp: S.score(state, ME).total,
      hand: { ...me.hand },
      roadAward: state.longestRoad.player,
      netAward: state.network.player
    };
  }

  /* Add an animation class and remove it when done so persistent elements can replay cleanly. */
  function pulse(node, cls, ms, delay = null) {
    if (!node) return;
    clearTimeout(fxTimers.get(node));
    if (delay !== null) node.style.setProperty('--d', delay + 'ms');
    if (node.classList.contains(cls)) { node.classList.remove(cls); node.getBoundingClientRect(); }
    node.classList.add(cls);
    fxTimers.set(node, setTimeout(() => {
      node.classList.remove(cls);
      if (delay !== null) node.style.removeProperty('--d');
    }, ms + (delay || 0)));
  }

  let diceFxTimers = [];
  let dieFaceCache = null;

  function dieInner(face) {
    if (!dieFaceCache) {
      dieFaceCache = [1, 2, 3, 4, 5, 6].map(n => {
        const tmp = document.createElement('div');
        tmp.innerHTML = die(n);
        return tmp.firstElementChild.innerHTML;
      });
    }
    return dieFaceCache[Math.max(1, Math.min(6, face)) - 1];
  }

  function clearDiceFx() {
    for (const id of diceFxTimers) clearTimeout(id);
    diceFxTimers = [];
    const fx = document.querySelector('.game-screen .dice-fx');
    if (fx) fx.remove();
  }

  /* Cycle believable tumbled faces while each die is airborne, landing on the true rolled value
   * right around the second bounce so screen readers always know the final result immediately. */
  function cycleDieFaces(diceEl, finalFaces) {
    if (!diceEl || !Array.isArray(finalFaces) || finalFaces.length < 2) return;
    const svgs = diceEl.querySelectorAll('.die');
    if (svgs.length < 2) return;
    const schedules = [
      { idx: 0, times: [0, 95, 195, 305], settle: 350 },
      { idx: 1, times: [0, 115, 225, 335], settle: 390 }
    ];
    for (const { idx, times, settle } of schedules) {
      const svgEl = svgs[idx];
      const target = finalFaces[idx];
      // Pick distinct intermediate faces that do not match the final value on the last tumble frame.
      let lastFace = target;
      times.forEach((ms, step) => {
        const pick = () => {
          let next = ((lastFace + 1 + Math.floor(Math.random() * 4)) % 6) + 1;
          if (step === times.length - 1 && next === target) next = (next % 6) + 1;
          lastFace = next;
          return next;
        };
        const face = pick();
        const apply = () => { if (svgEl.isConnected) svgEl.innerHTML = dieInner(face); };
        if (ms === 0) apply();
        else diceFxTimers.push(setTimeout(apply, ms));
      });
      diceFxTimers.push(setTimeout(() => {
        if (svgEl.isConnected) svgEl.innerHTML = dieInner(target);
      }, settle));
    }
  }

  /* Spawn warm parchment dust puffs, tabletop grain specks, and flat perspective impact rings
   * synchronized to the three dice wood-knock bounces (~205ms, ~345ms, ~435ms). */
  function spawnDiceDust(diceEl) {
    if (!diceEl) return;
    const old = diceEl.querySelector('.dice-fx');
    if (old) old.remove();
    const layer = document.createElement('span');
    layer.className = 'dice-fx';
    layer.setAttribute('aria-hidden', 'true');

    const parts = [];
    const makeMote = (xPct, delay, dx, dy, size, dur, kind) =>
      `<i class="dice-mote ${kind}" style="--x:${xPct}%;--d:${delay}ms;--dx:${dx.toFixed(1)}px;--dy:${dy.toFixed(1)}px;--s:${size.toFixed(1)}px;--dur:${dur}ms"></i>`;
    const makeRing = (xPct, delay, size, dur, kind) =>
      `<i class="dice-ring ${kind}" style="--x:${xPct}%;--d:${delay}ms;--s:${size}px;--dur:${dur}ms"></i>`;

    // Two dice sit roughly at 25% and 75% across the .dice box.
    const hits = [
      { x: 25, t1: 200, t2: 350, t3: 455, dir: -1 },
      { x: 75, t1: 235, t2: 385, t3: 495, dir: 1 }
    ];
    for (const h of hits) {
      // Primary heavy landing: impact ring + soft puffs + crisp grain specks
      parts.push(makeRing(h.x, h.t1, 44, 380, 'is-major'));
      parts.push(makeRing(h.x, h.t2, 30, 300, 'is-minor'));

      for (let i = 0; i < 5; i++) {
        const angle = (i / 4) * Math.PI - Math.PI * 0.5;
        const spread = (i - 2) * 8 + (Math.random() * 6 - 3) + h.dir * 3;
        const drift = spread * 1.35;
        const lift = -(6 + Math.abs(Math.cos(angle)) * 10 + Math.random() * 6);
        const size = 6 + Math.random() * 6;
        parts.push(makeMote(h.x + spread * 0.5, h.t1, drift, lift, size, 420 + Math.floor(Math.random() * 140), 'is-puff'));
      }
      for (let i = 0; i < 4; i++) {
        const side = i < 2 ? -1 : 1;
        const dx = side * (12 + Math.random() * 18) + h.dir * 3;
        const dy = -(10 + Math.random() * 14);
        const size = 2.2 + Math.random() * 1.8;
        parts.push(makeMote(h.x + side * 6, h.t1 + 8, dx, dy, size, 340 + Math.floor(Math.random() * 120), 'is-speck'));
      }
      // Secondary bounce smaller puffs
      for (let i = 0; i < 3; i++) {
        const side = i === 1 ? (Math.random() < .5 ? -1 : 1) : (i === 0 ? -1 : 1);
        const dx = side * (8 + Math.random() * 10);
        const dy = -(5 + Math.random() * 7);
        parts.push(makeMote(h.x + side * 4, h.t2, dx, dy, 4.5 + Math.random() * 3.5, 320 + Math.floor(Math.random() * 90), 'is-puff'));
      }
      // Final settle micro specks
      parts.push(makeMote(h.x - 5, h.t3, -9 - Math.random() * 6, -4 - Math.random() * 4, 2.5, 280, 'is-speck'));
      parts.push(makeMote(h.x + 5, h.t3, 9 + Math.random() * 6, -4 - Math.random() * 4, 2.5, 280, 'is-speck'));
    }

    layer.innerHTML = parts.join('');
    diceEl.append(layer);
    diceFxTimers.push(setTimeout(() => { if (layer.isConnected) layer.remove(); }, 1050));
  }

  /* Tactile, tabletop-calm movements on the dashboard, turn pill and player plaques. */
  function liven(events, prev) {
    if (document.hidden) return;
    const find = q => document.querySelector('.game-screen ' + q);
    const sameSeat = prev && prev.seat === ME;
    const me = state.players[ME];
    const hasRoll = events.some(e => e.type === 'roll');
    const wasRaidLoss = events.some(e => (e.type === 'steal' && e.victim === ME) || (e.type === 'discard' && e.player === ME));
    const gainSeen = new Set();

    for (const e of events) {
      if (e.type === 'roll') {
        const diceEl = find('.dice');
        clearDiceFx();
        pulse(diceEl, 'rolling', 820);
        pulse(find('.rolled'), 'is-fresh', 760);
        if (!calm.matches && diceEl) {
          cycleDieFaces(diceEl, e.dice || state.dice);
          spawnDiceDust(diceEl);
        }
      }
      if (e.type === 'buyCard' && e.player === ME) {
        pulse(find(`.dev-card[data-card="${e.card}"]`), 'is-new', 560);
      }
      if (e.type === 'gain' && e.player === ME) {
        for (const r in e.gains) if (e.gains[r]) gainSeen.add(r);
      }
      if (e.type === 'steal' && e.player === ME && e.res) gainSeen.add(e.res);
    }

    if (sameSeat) {
      for (const r of IT.RESOURCES) {
        if (me.hand[r] > prev.hand[r]) gainSeen.add(r);
      }
      let spendIdx = 0;
      for (const r of IT.RESOURCES) {
        if (me.hand[r] < prev.hand[r]) {
          const card = find(`[data-res="${r}"]`);
          pulse(card, wasRaidLoss ? 'lost' : 'spent', 460, Math.min(spendIdx * 40, 140));
          spendIdx++;
        }
      }
      if (S.score(state, ME).total > prev.vp) {
        pulse(find('.vp'), 'is-up', 520, hasRoll ? 360 : 60);
      }
      if (state.current !== prev.current && state.phase !== 'over') {
        pulse(el('turn-pill'), 'is-turn-in', 420);
        pulse(find('.plaque.is-active'), 'is-turn-in', 440);
      }
      if (state.longestRoad.player !== prev.roadAward && state.longestRoad.player !== null) {
        pulse(find('.plaque-stats [data-award="road"]'), 'is-award-in', 680);
        if (state.longestRoad.player === ME) pulse(find('.dash-stats [data-award="road"]'), 'is-award-in', 680);
      }
      if (state.network.player !== prev.netAward && state.network.player !== null) {
        pulse(find('.plaque-stats [data-award="network"]'), 'is-award-in', 680);
        if (state.network.player === ME) pulse(find('.dash-stats [data-award="network"]'), 'is-award-in', 680);
      }
    }

    let gainIdx = 0;
    const baseDelay = hasRoll ? 350 : 30;
    for (const r of IT.RESOURCES) {
      if (!gainSeen.has(r)) continue;
      pulse(find(`[data-res="${r}"]`), 'gained', 580, baseDelay + Math.min(gainIdx * 65, 260));
      gainIdx++;
    }
  }

  /* ---- 10. Update ----------------------------------------------------------------------------------------------- */

  function draw() {
    const places = targets();
    drawTools();
    drawBoardTexts();
    drawPlaques();
    drawLog();
    drawDashboard(places);
    drawHoldings();
    if (IT.Render.draw(state, places, ME)) strayed = true;
    if (tipOwner && !tipOwner.isConnected) hideTip();
    return places;
  }

  function update(events, action) {
    const prev = lastSnap;
    state = game.state;
    ME = game.seat || 0;
    room = IT.Room.info();
    if (state.lesson) IT.Tutorial.look();
    sending = !!(room && room.pending);           // what comes in meanwhile may be somebody else's move
    if (state.phase === 'main' && state.current === ME && state.freeRoads > 0) mode = 'road';
    else if (mode && (state.current !== ME || state.phase !== 'main' || Rules.buildBlocker(state, ME, mode))) mode = null;
    const places = draw();
    if (events.length || (action && action.type === 'cancelTrade')) {
      if (events.length) {
        IT.Render.animate(state, events);
        liven(events, prev);
      }
      const freshLog = events.length ? tell(events) : [];
      playSounds(events, action, freshLog);
      if (game.settings.cues) IT.Audio.playCue(events, { state, me: ME, before: prev && prev.seat === ME ? prev.current : null });
    }
    lastSnap = snapOf();
    const offer = state.proposal;
    agreedWith = offer && offer.from !== ME && offer.replies[ME] ? offer.from : null;
    IT.Dialogs.sync(state, events, action);
    follow(places);
    ask();
    IT.Device.watch();
  }

  function newBoard() {
    clearDiceFx();
    state = game.state;
    ME = game.seat || 0;
    room = IT.Room.info();
    mode = cameFrom = warned = null;
    lastSnap = null;
    lastEntry = state.log[state.log.length - 1] || null;
    task = lastAsked = '';
    el('toasts').replaceChildren();
    toggleLog(false);
    IT.Render.newBoard(state);
    update([]);
  }

  /* ---- 11. Setting up --------------------------------------------------------------------------------------------- */

  const KEYS = { r: 'roll', e: 'end', 1: 'road', 2: 'outpost', 3: 'haven', 4: 'card', t: 'trade', p: 'pause', '+': 'zoom:in', '=': 'zoom:in', '-': 'zoom:out', 0: 'zoom:all' };
  /* Single keys can be switched off, since they get in the way of some people's software. */
  const keysOn = () => game.settings.keys !== false;
  const fingers = matchMedia('(hover: none)');                      // and no keyboard to speak of
  function keyHint(key) { return keysOn() && !fingers.matches ? ` (${key})` : ''; }

  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || IT.Dialogs.isOpen()) return;
    if (e.key === 'Escape') {
      hideTip();
      if (!el('log-full').hidden) { toggleLog(false); focusOn(el('log-more')); }
      else if (IT.Render.answer(false)) return;
      else if (mode && !state.freeRoads) run('cancel');
      return;
    }
    const command = keysOn() && KEYS[e.key.toLowerCase()];
    if (!command) return;
    e.preventDefault();
    run(command);
  }

  const ignore = e => { e.stopPropagation(); e.preventDefault(); };

  /* One press is one press, however long the key is held. And a double press is one as well if the first
   * has moved the focus on, since the second was not meant for what is there now. */
  let entered = null;
  function onAnyKey(e) {
    if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    touched(true);
    const button = ['Enter', ' '].includes(e.key) && e.target.closest('button, [role="button"]'), before = entered;
    entered = button ? { button, command: button.dataset.do, key: e.key, time: e.timeStamp } : null;
    if (!button) return;
    const quick = before && before.key === e.key && e.timeStamp - before.time < 350;
    const elsewhere = before && before.button !== button && (!button.dataset.do || before.command !== button.dataset.do);
    if (e.repeat || (quick && elsewhere)) ignore(e);
  }

  /* A double click, or a double tap, is one click. Its second half would hit whatever the first has put
   * there, such as the edge of a dialog. Only the buttons that count may be clicked as fast as one likes.
   * Whoever goes on clicking gets through again after a moment. */
  let clicked = null;                 // the press that led to the last click that counted
  function onAnyClick(e) {
    if (!e.detail || !press) return;  // it came from the keyboard
    if (held) return ignore(e);       // the button has only been asked what it is for
    const before = clicked, since = before ? press.time - before.time : Infinity;
    const second = press.finger ? since < 350 : e.detail === 2 || (e.detail > 2 && since < 500);      // not every phone counts taps
    // A click on a label goes on to its box. That makes two clicks for one press.
    if (second && before && before !== press && !e.target.closest('[data-do^="step:"], [data-do^="zoom:"]') &&
      Math.hypot(press.x - before.x, press.y - before.y) < (press.finger ? 24 : 12)) return ignore(e);
    clicked = press;
  }

  function init(controller) {
    game = controller;
    const screen = document.querySelector('.game-screen');
    IT.Icons.mount();
    IT.Render.init(el('board-map'), pick);
    IT.Dialogs.init(game);
    el('brand-logo').innerHTML = IT.Logo.sign() + IT.Logo.word();
    screen.addEventListener('click', e => {
      const target = e.target.closest('[data-do]');
      if (!target) return;
      const command = target.dataset.do;
      pressed = e.detail ? { command, x: e.clientX, y: e.clientY } : null;
      run(command);
    });
    /* A mouse wheel turns down, but the cards lie side by side. */
    screen.addEventListener('wheel', e => {
      const row = e.target.closest('.dev-row'), before = row && row.scrollLeft;
      if (!row || e.deltaX || e.ctrlKey || e.shiftKey) return;
      row.scrollLeft += e.deltaY * (e.deltaMode ? 30 : 1);      // in lines or in pixels
      if (row.scrollLeft !== before) e.preventDefault();
    }, { passive: false });
    addEventListener('pointerdown', e => {
      touched(false);
      press = { x: e.clientX, y: e.clientY, time: e.timeStamp, finger: e.pointerType !== 'mouse' };
    }, true);
    if (matchMedia('(pointer: coarse)').matches) touched(false);      // a phone or a tablet
    document.addEventListener('keydown', onAnyKey, true);
    document.addEventListener('click', onAnyClick, true);
    document.addEventListener('keydown', onKey);
    small.addEventListener('change', () => { arrange(); toggleLog(false); update([]); });
    arrange();
    wireTips();
    wireFingers();
    setInterval(tick, 500);
  }

  /* For the sheets of a small screen. */
  const parts = { why, prompt, myMove, nameOf, seatOf, online, absence, plural, low, menuItems, rounds, piles, awards, atRisk, BUILDS };

  IT.UI = { init, newBoard, update, toast, run, focusDashboard, clock, parts };
})(globalThis.IT = globalThis.IT || {});
