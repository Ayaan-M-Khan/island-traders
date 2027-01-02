/* sheets.js: what a small screen has no room for, in six sheets.
 *
 *   build     what you can build, what it costs, what you have of that, and why it is not possible now
 *   cards     your development cards
 *   hand      your resources, the hand limit and the two awards
 *   log       everything that has happened
 *   players   everything about everybody at the table
 *   more      pause, new game, rules, settings, the tutorial, the room and the sound
 *
 * They are dialogs like any other and are painted again after every move, see dialogs.js. The rivals do not
 * wait while one is open. ui.js lends its words and its answer to why(), so that a sheet can never disagree
 * with the rest of the screen. What needs a place on the map closes the sheet first.
 */
(function (IT) {
  'use strict';

  const S = IT.State, { topoOf } = IT.Board, { svg } = IT.Icons, { card } = IT.CardArt, RES = IT.RESOURCES;
  const { head, body, button, off, escape, dismiss, draft, LEVELS } = IT.Dialogs.parts;
  const { why, prompt, myMove, nameOf, seatOf, online, absence, plural, low, menuItems, rounds, piles, awards, atRisk, BUILDS } = IT.UI.parts;
  const list = new Intl.ListFormat('en-GB');      // a, b and c

  const game = () => IT.game.state, seat = () => IT.game.seat, me = () => game().players[seat()];

  /* A sheet covers the prompt. So whoever cannot see the screen hears from here when it is their move. */
  const sheet = (name, title, ...inside) =>
    `<p class="sr-only" role="status">${myMove() ? escape(prompt().title) : ''}</p>` + head(name, title) + body(...inside);
  /* The line that says why something is not possible. dialogs.js points to it if somebody tries all the same. */
  const reason = text => (text ? `<p class="reason" role="status">${escape(text)}</p>` : '');
  /* What stands in the way of all of these, such as dice that have not been rolled. Then it is said once. */
  function gate(commands) {
    const reasons = new Set(commands.map(why));
    return commands.length > 1 && reasons.size === 1 ? [...reasons][0] : null;
  }

  /* ---- Build ------------------------------------------------------------------------------------ */

  const NAMES = { road: ['Road', 'Build'], outpost: ['Outpost', 'Build'], haven: ['Haven', 'Upgrade'], card: ['Development card', 'Buy'] };

  function build() {
    const { hand, cards } = me(), pieces = Object.keys(BUILDS), stop = gate(pieces);
    const left = { ...S.piecesLeft(game(), seat()), card: game().deck.length };
    const drawn = cards.slice(draft().had).map(c => IT.CARDS[c.type].name);      // since the sheet was opened
    const row = piece => {
      const [name, verb] = NAMES[piece], { label, tip } = BUILDS[piece], cost = IT.COSTS[piece], not = why(piece);
      const price = RES.filter(r => cost[r]).map(r => `<li${hand[r] < cost[r] ? ' class="short"' : ''}>${svg(r)}<span aria-hidden="true">${hand[r]}<i>/${cost[r]}</i></span>
        <span class="sr-only">${cost[r]} ${low(r)}, you have ${hand[r]}</span></li>`).join('');
      return `<li class="offer">
        <span class="bay">${svg(piece)}</span>
        <div class="offer-what"><h3>${name} <small>${left[piece]} left</small></h3><ul class="price">${price}</ul></div>
        ${button(piece, verb, 'jungle', off(not) + ` aria-label="${label}${not ? '. ' + escape(not) : ''}"`)}
        <p class="offer-text">${tip}</p>${reason(stop ? IT.Rules.help.missingText(me(), cost) : not)}
        ${piece === 'card' && drawn.length ? `<p class="drawn" role="status">${svg('card')}You drew ${list.format(drawn)}.</p>` : ''}
      </li>`;
    };
    return sheet('build', 'Build', reason(stop) || '<p class="sheet-note">Each price shows what you have / what it takes.</p>',
      `<ul class="offers" style="--pc:${IT.SEATS[seat()].color}">${pieces.map(row).join('')}</ul>`);
  }

  /* ---- Development cards --------------------------------------------------------------------------- */

  function cards() {
    const held = piles(me()), stop = gate(held.filter(({ counts }) => !counts).map(({ type }) => 'play:' + type));
    const row = ({ type, info, n, counts }) => {
      const not = why('play:' + type);
      return `<li class="offer">
        ${card(type)}
        <div class="offer-what"><h3>${info.name}${n > 1 ? ` <small>${n} cards</small>` : ''}</h3></div>
        ${counts ? `<b class="worth">${svg('star')}${n}</b>` : button('play:' + type, 'Play', 'jungle', off(not) + ` aria-label="Play ${info.name}${not ? '. ' + escape(not) : ''}"`)}
        <p class="offer-text">${info.text}</p>${counts || !stop ? reason(not) : ''}
      </li>`;
    };
    if (!held.length) {
      return sheet('cards', 'Your cards', `<p class="dev-empty">${svg('card')}<span><b>No cards yet</b>You can buy one under Build. It may bring free roads, extra resources or a secret point.</span></p>`);
    }
    return sheet('cards', 'Your cards', reason(stop) || '<p class="sheet-note">You can play one card per turn, and not in the turn in which you buy it.</p>',
      `<ul class="offers">${held.map(row).join('')}</ul>`);
  }

  /* ---- The hand ---------------------------------------------------------------------------------------- */

  function hand() {
    const s = game(), n = S.handSize(me()), guarded = S.isGuarded(s, seat());
    const mine = Object.keys(s.buildings).filter(v => s.buildings[v].player === seat());
    const beside = new Set(mine.flatMap(v => topoOf(s).vertices[v].hexes));      // the tiles that pay me
    const row = r => {
      const rate = S.marketRate(s, seat(), r), tiles = [...beside].filter(h => s.tiles[h].terrain === r), pay = tiles.filter(h => h !== s.raider || guarded);
      const numbers = list.format([...new Set(pay.map(h => s.tiles[h].token))].sort((a, b) => a - b).map(String));
      return `<li style="--rc:${IT.RES_INFO[r].color}"><span class="res-pic">${svg(r)}</span>
        <div><b>${IT.RES_INFO[r].name}</b><p>${IT.RES_INFO[r].from}. ${numbers ? `Yours pay on ${numbers}.` : tiles.length ? '' : 'You have no building there.'}${
          pay.length < tiles.length ? ' The raider blocks one.' : ''}</p>
        <p${me().hand[r] >= rate ? ' class="enough"' : ''}>The market takes ${rate} for 1 other card.</p></div>
        <b class="stock-n">${me().hand[r]}</b></li>`;
    };
    const limit = guarded && n > IT.HAND_LIMIT ? 'Your Raider Guard keeps them safe if a 7 is rolled.'
      : atRisk() ? `If a 7 is rolled now, you lose ${Math.floor(n / 2)} of them.` : `With more than ${IT.HAND_LIMIT}, a 7 costs you half of them.`;
    const way = ({ icon, name, n, held, goal, track, who, rule }) => `<section class="tray award"><h3>${svg(icon)}${name}</h3>
      <p class="stat" aria-hidden="true"><b>${n}</b>${held === seat() ? '' : ` of ${goal}`}<span class="track">${track}</span></p><p>${escape(who)} ${rule}${held === seat() ? '' : ` You have ${n}.`}</p></section>`;
    return sheet('hand', 'Your hand', `<p class="limit${atRisk() ? ' over' : ''}">${svg(atRisk() ? 'raider' : 'hand')}<span><b>${plural(n, 'card')}.</b> ${limit}</span></p>`,
      `<ul class="stock">${RES.map(row).join('')}</ul>`, `<h3 class="field-group">Awards <small>2 points each</small></h3>`, awards().map(way).join(''));
  }

  /* ---- The log ---------------------------------------------------------------------------------------------- */

  const log = () => sheet('log', 'Game log', `<div class="rounds">${rounds()}</div>`).replace('<div class="dialog-body"', '<div class="dialog-body" tabindex="0"');

  /* ---- The players -------------------------------------------------------------------------------------------- */

  function players() {
    const s = game(), over = s.phase === 'over', waiting = S.waitingOn(s);
    const figure = (icon, n, text, held) => `<li${held ? ' class="holds-award"' : ''}><b>${svg(icon)}${n}</b><span>${text}</span></li>`;
    const level = p => (LEVELS.find(([value]) => value === p.level) || [])[1];
    const kind = p => (p.id === seat() ? 'You' : p.human || (online() && seatOf(p.id).kind === 'human') ? 'Human' : level(p) ? level(p) + ' bot' : 'Bot');
    return sheet('players', 'Players', `<p class="sheet-note">First to ${s.limits.goal} points wins.</p>`, `<ul class="crew">${s.players.map(p => {
      const you = p.id === seat(), score = S.score(s, p.id), open = you || over;
      const from = [score.outposts && plural(score.outposts, 'outpost'), score.havens && plural(score.havens / 2, 'haven'), score.road && 'the longest road',
        score.network && 'the largest trading network', open && score.cache && plural(score.cache, 'hidden cache')].filter(Boolean);
      const news = [absence(p), !over && s.current === p.id && (you ? 'Your turn.' : 'Their turn.'),
        !over && s.current !== p.id && waiting.includes(p.id) && 'The game waits for them.', S.isGuarded(s, p.id) && 'Raider Guard is active.'].filter(Boolean);
      return `<li class="tray${!over && s.current === p.id ? ' is-active' : ''}"><span class="seat" style="--pc:${IT.SEATS[p.id].color}">${svg('outpost')}</span>
        <div class="crew-who"><h3>${escape(nameOf(p.id))}</h3><p>${you ? '' : kind(p) + '. '}${news.join(' ')}</p></div>
        <b class="crew-points">${svg('star')}${open ? score.total : score.visible}<span class="sr-only"> points</span></b>
        <ul class="figures">${figure('hand', S.handSize(p), 'Cards in hand')}${figure('card', p.cards.length, 'Development cards')}${
          figure('link', p.links, 'Trade links', score.network)}${figure('route', S.roadLength(s, p.id), 'Longest road', score.road)}</ul>
        <p class="crew-from">${from.length ? 'Points from ' + list.format(from) + '.' : 'No points yet.'}</p></li>`;
    }).join('')}</ul>`);
  }

  /* ---- More ------------------------------------------------------------------------------------------------------ */

  function more() {
    const room = IT.Room.info(), { sound } = IT.game.settings, { master } = IT.Audio.getSettings(), [fresh, again, pause, ...rest] = menuItems();
    const way = ([command, icon, text, hint]) => button('go:' + command, `${svg(icon)}<span>${text}<small>${escape(why(command) || hint)}</small></span>`, 'quiet', off(why(command)));
    return sheet('more', 'More', `<div class="ways">${[pause, fresh, again, ...rest, ['tutorial', 'learn', 'Tutorial', 'A small practice game, step by step'],
      room ? ['online', 'people', `Room ${escape(room.code)}`, 'Who is here, and the way out'] : ['online', 'people', 'Play Online', 'With friends and a room code']].map(way).join('')}</div>`,
    `<label class="field switch"><span class="field-name">Sound</span><span class="field-hint">Dice, building and trading effects</span>
      <input type="checkbox" role="switch" name="sound"${sound ? ' checked' : ''}></label>
    <div class="field slide"><label class="field-name" for="more-volume">Volume</label><div class="field-hint" id="more-volume-hint">You hear it when you let go</div>
      <input type="range" id="more-volume" name="master" min="0" max="100" step="5" value="${Math.round(master * 100)}" aria-describedby="more-volume-hint"${sound ? '' : ' disabled'}></div>
    <div class="settings-audio-row"><div class="field-hint">Ocean ambience, single volumes and previews</div>${button('go:audio', svg('sound') + 'Audio Settings', 'quiet')}</div>`);
  }
  function change({ name, type, checked, value }) {
    if (type !== 'checkbox') return IT.Audio.setVolume(name, value / 100), IT.Audio.play('gain');
    IT.game.setSetting(name, checked);
    IT.Audio.playUI(checked ? 'toggleOn' : 'toggleOff');
  }

  /* ---- The list ---------------------------------------------------------------------------------------------------- */

  const leave = command => { dismiss(); IT.UI.run(command); };
  const add = (name, html, rest, commands) => IT.Dialogs.add(name, { html, look: 'sheet', live: true, fits: () => true, ...rest }, commands);

  add('build', build, { draft: () => ({ had: me().cards.length }) }, {
    road: () => leave('road'),
    outpost: () => leave('outpost'),
    haven: () => leave('haven'),
    card: () => IT.UI.run('card')       // needs no place, and somebody may want another one
  });
  add('cards', cards, {}, { play: type => leave('play:' + type) });
  add('hand', hand);
  add('log', log);
  add('players', players);
  add('more', more, { change }, { go: leave });
})(globalThis.IT = globalThis.IT || {});
