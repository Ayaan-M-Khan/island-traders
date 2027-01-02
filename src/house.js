/* house.js: the choices about the island and the rules, for a new game and for the waiting room.
 *
 *   form()    what can be chosen, with a live picture of the island. For a guest: what the host has chosen
 *   input()   a slider moves: the page follows at once
 *   picked()  a control has a new value: which setting is that, and what is it now?
 *   words()   all of it in one line
 *
 * Who shows the form says in its draft what a choice does: `house: { set(key, value), reseed() }`. Alone that
 * is the next game, in a room it is the room. The island is made here as it will be made for the game, from
 * the same settings and the same seed, so what you see is what you get.
 *
 * At the end is the dialog that sets up a game against the computer.
 */
(function (IT) {
  'use strict';

  const { head, body, foot, button, seg, radios, flip, plural, paint, entry, draft, still, crest, begun, LEVELS } = IT.Dialogs.parts;
  const { svg } = IT.Icons, { ABUNDANCE, MAPS, SUITS, TILES } = IT;
  const SHARE_MS = 150;                 // while a slider moves, a room hears about it this often

  const ISLANDS = [['shuffled', 'Shuffled'], ['charted', 'Charted']];
  const SIZES = Object.entries(MAPS);
  /* What a guest or a saved room does not mention is as usual. */
  const whole = settings => ({ ...IT.DEFAULT_SETTINGS, ...settings });
  const sizeOf = s => (s.map === 'auto' ? SUITS[s.players] : s.map);
  const charted = s => s.board === 'charted';
  const timeOf = n => (!n ? 'Off' : n < 60 ? n + ' s' : n % 60 ? `${Math.floor(n / 60)}:${n % 60} min` : n / 60 + ' min');

  /* ---- The island that these settings make ------------------------------------------------------ */

  let made = { key: '' };               // the last one, for most repaints are about something else
  function island(s, seed) {
    const tiles = IT.Board.tilesFor(s), key = [seed, tiles, s.players, s.board, s.abundance, s.apart, s.fair, s.wrecks].join();
    if (made.key !== key) {
      const board = IT.Board.generate(s, seed);
      made = { key, board, svg: IT.Preview.island(board), plenty: IT.Board.plenty?.(s, board.tiles) };
    }
    return made;
  }

  function picture(s, seed, shuffle) {
    const { key, board, svg: drawing } = island(s, seed), ports = board.ports.length, wrecks = board.wrecks.length;
    const facts = [plural(board.tiles.length, 'tile'), ports && plural(ports, 'port'), wrecks && plural(wrecks, 'wreck')].filter(Boolean);
    return `<div class="house-view"><div class="house-map" data-still="${key}" role="img" aria-label="The island: ${facts.join(', ')}">${drawing}</div>
      <p class="house-facts">${facts.map(text => `<span>${text}</span>`).join(' ')}</p>${shuffle ? button('shuffle', svg('restart') + 'Shuffle', 'quiet', ' aria-label="Shuffle: another island"') : ''}</div>`;
  }

  /* ---- Resource Abundance ------------------------------------------------------------------------- */

  const ABOUT = ['Many 2, 3, 11 and 12. Every card counts.', 'The usual numbers.', 'More numbers that are rolled often.',
    'Many 5, 6, 8 and 9. Hands fill up fast.', 'Almost every tile has a number that is rolled often.'];
  const nearest = n => ABUNDANCE.reduce((best, [at], i) => (Math.abs(at - n) < Math.abs(ABUNDANCE[best][0] - n) ? i : best), 0);
  /* "Classic", or "between Classic and Abundant". */
  function placeOf(n) {
    const above = ABUNDANCE.findIndex(([at]) => at >= n), [at, name] = ABUNDANCE[above];
    return at === n ? name : `between ${ABUNDANCE[above - 1][1]} and ${name}`;
  }
  function yieldOf(plenty) {
    if (!plenty) return '';
    const n = plenty.toFixed(1);
    return n === '1.0' ? 'About as many cards as Classic' : `About ${n}x Classic`;
  }

  /* How many tiles have each number. The bars grow and shrink with the slider. */
  function numbers(tiles) {
    const all = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].map(n => [n, tiles.filter(t => t.token === n).length]), most = Math.max(...all.map(([, n]) => n));
    return `<div class="tally" aria-hidden="true">${all.map(([n, times]) => `<span class="${n === 6 || n === 8 ? 'hot' : ''}"><i style="--n:${times / most}"></i>${n}</span>`).join('')}</div>`;
  }

  /* A real slider. data-live: dialogs.js keeps its place up to date as well. */
  const slider = (key, label, now, [min, max], text) => `<input type="range" class="audio-range house-range" id="house-${key}" name="${key}" min="${min}" max="${max}" step="1"
      value="${now}" data-live aria-label="${label}" aria-describedby="h-${key}" aria-valuetext="${text}">`;

  function abundance(s, { board, plenty }) {
    const n = s.abundance, more = yieldOf(plenty);
    return `<div class="house-field plenty"><div class="house-line"><b>Resource Abundance</b><output>${n}</output></div>
      <p class="field-hint" id="h-abundance">${ABOUT[nearest(n)]}</p>
      ${slider('abundance', 'Resource Abundance', n, [0, 100], `${n}, ${placeOf(n)}${more ? '. ' + more : ''}`)}
      <div class="stops" role="group" aria-label="Five usual amounts">${ABUNDANCE.map(([at, name]) =>
        `<button type="button" data-do="abundance:${at}" aria-pressed="${at === n}">${name}</button>`).join('')}</div>
      ${numbers(board.tiles)}${more ? `<p class="yield">${svg('hand')}<span><b>${more}</b></span></p>` : ''}</div>`;
  }

  /* ---- The size of the island ------------------------------------------------------------------------ */

  function sizes(s) {
    const now = sizeOf(s), suits = SUITS[s.players], tiles = IT.Board.tilesFor(s), due = MAPS[suits].tiles;
    const size = (key, name, what, who) => `<label class="size"><input type="radio" id="map-${key}" name="map" value="${key}"${now === key ? ' checked' : ''}>
      <span><b>${name}</b><small>${what}</small><small>${who}</small>${key === suits ? `<i>Suits ${s.players}</i>` : ''}</span></label>`;
    const note = tiles < due ? `Tight for ${s.players} players. Good places go fast.` : tiles > due ? `Plenty of room for ${s.players} players.` : '';
    return `<fieldset class="house-field"><legend>Map size</legend><div class="sizes">${
      SIZES.map(([key, { name, tiles: n, seats }]) => size(key, name, n + ' tiles', seats.join('–') + ' players')).join('')}${
      size('custom', 'Custom', s.map === 'custom' ? s.tiles + ' tiles' : `${TILES.least}–${TILES.most} tiles`, 'You choose')}</div>
      ${s.map === 'custom' ? `<div class="house-line"><b>Tiles</b><output>${s.tiles}</output></div><p class="sr-only" id="h-tiles">Tiles of land</p>
        ${slider('tiles', 'Tiles', s.tiles, [TILES.least, TILES.most], plural(s.tiles, 'tile'))}` : ''}
      <p class="field-hint house-note" role="status">${note}</p></fieldset>`;
  }

  /* ---- The form ----------------------------------------------------------------------------------------- */

  let unfolded = false;                 // the choices that few people need
  /* Where a slider is while it moves. No repaint may take it back. */
  const held = () => draft().held || {};
  const settle = () => { draft().held = {}; clearTimeout(telling); telling = null; };

  const on = yes => (yes ? 'On' : 'Off');
  /* All choices in a few words, for the next game or for one that is running. */
  function words(settings) {
    const s = whole(settings), { name } = MAPS[sizeOf(s)] || { name: 'Custom' }, land = plural(IT.Board.tilesFor(s), 'tile');
    return [charted(s) ? `Charted island, ${land}` : `${name} island, ${land}`, !charted(s) && `abundance ${s.abundance} (${placeOf(s.abundance)})`,
      s.goal + ' points to win', s.timer ? timeOf(s.timer) + ' per turn' : 'no turn timer', s.wrecks && 'Shipwreck Traders'].filter(Boolean).join(' · ');
  }

  function facts(s, { plenty }) {
    const all = [['Map size', charted(s) ? 'Charted' : (MAPS[sizeOf(s)] || { name: 'Custom' }).name],
      !charted(s) && ['Resource Abundance', `${s.abundance}, ${placeOf(s.abundance)}`], yieldOf(plenty) && ['Cards', yieldOf(plenty)],
      ['Points to win', s.goal], ['Turn timer', timeOf(s.timer)], ['Shipwreck Traders', on(s.wrecks)],
      !charted(s) && ['6 and 8 kept apart', on(s.apart)], !charted(s) && ['Balanced resources', on(s.fair)]].filter(Boolean);
    return `<dl class="room-facts">${all.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
  }

  /* `more`: fields of whoever shows the form, for the part that is folded away. */
  function form(settings, { editable = true, seed, more = '' } = {}) {
    const s = whole({ ...settings, ...(editable ? held() : {}) }), now = island(s, seed), fixed = charted(s);
    if (!editable) return `<div class="house">${picture(s, seed)}<div class="house-choices">${facts(s, now)}</div></div>`;
    const few = [s.timer ? timeOf(s.timer) + ' per turn' : 'no timer', s.wrecks && 'shipwrecks', fixed && 'charted island', !fixed && !s.apart && '6 and 8 anywhere', !fixed && !s.fair && 'luck of the draw'];
    return `<div class="house">${picture(s, seed, !fixed)}<div class="house-choices">${
      fixed ? '<p class="field-hint house-note">The charted island is the same every time. Choose a shuffled one under More options for other sizes and numbers.</p>' : sizes(s) + abundance(s, now)}</div></div>
      <div class="house-rest">${still(radios('goal', 'Points to win', 'More points, longer game', s.goal, IT.GOALS.map(n => [n, String(n)])))}
      <button type="button" class="fold" data-do="unfold" aria-expanded="${unfolded}" aria-controls="house-more"><b>More options</b><small>${few.filter(Boolean).join(', ')}</small></button>
      <div class="house-more" id="house-more"${unfolded ? '' : ' hidden'}>${
        still(radios('timer', 'Turn timer', 'When it runs out, the computer ends the turn', s.timer, IT.TIMERS.map(n => [n, timeOf(n)])))}${
        flip('wrecks', 'Shipwreck Traders', 'Wrecks on the coast make a new offer every round', s.wrecks)}${
        fixed ? '' : flip('apart', 'Keep 6 and 8 apart', 'The two best numbers never lie side by side', s.apart) +
          flip('fair', 'Balanced resources', 'No resource gets much better numbers than the others', s.fair)}${
        still(radios('board', 'Island', 'Charted is the same island every time', s.board, ISLANDS))}${more}</div></div>`;
  }

  /* ---- What the controls do ---------------------------------------------------------------------------------- */

  const SLIDERS = ['abundance', 'tiles'], SWITCHES = ['wrecks', 'apart', 'fair'], COUNTED = ['goal', 'timer', 'players'];

  /* The setting behind a control and its new value, or null if it is none of this form. The size that suits the number of
   * players goes on doing so when that number changes. */
  function picked({ name, value, checked }, players) {
    if (SLIDERS.includes(name)) { settle(); return [name, +value]; }
    if (SWITCHES.includes(name)) return [name, checked];
    if (COUNTED.includes(name)) return [name, +value];
    if (name === 'map') return [name, value === SUITS[players] ? 'auto' : value];
    return name === 'board' ? [name, value] : null;
  }

  let frame = 0, telling = null;
  /* While a slider moves. The dialog is painted once per frame at most, and a room gets a look now and then. */
  function input({ name, value }) {
    if (!SLIDERS.includes(name)) return;
    const d = draft();
    d.held = { [name]: +value };
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => ['setup', 'online'].forEach(name => paint(entry(name))));
    if (d.house.live && !telling) telling = setTimeout(() => { telling = null; if (name in d.held) d.house.set(name, d.held[name]); }, SHARE_MS);
  }

  const commands = {
    abundance: n => { IT.Audio.playUI('select'); settle(); draft().house.set('abundance', +n); },
    shuffle() { IT.Audio.playUI('click'); draft().house.reseed(); },
    unfold() { IT.Audio.playUI('click'); unfolded = !unfolded; ['setup', 'online'].forEach(name => paint(entry(name))); }
  };

  /* ---- A new game against the computer --------------------------------------------------------------------------- */

  const OPENINGS = [['choose', 'I place my own'], ['quick', 'Place them for me']];

  function setup() {
    const { settings, nextSeed } = IT.game, { levels, each } = draft(), { players } = settings, rivals = players - 1, used = levels.slice(0, rivals);
    const same = used.every(level => level === used[0]), first = html => (begun() ? html : still(html));
    const row = (level, i) => `<li>${crest(i + 1)}<span class="rival"><b>${IT.SEATS[i + 1].name}</b></span>${
      still(seg('level-' + (i + 1), `aria-label="Level of ${IT.SEATS[i + 1].name}"`, level, LEVELS))}</li>`;
    return head('setup', 'New game') + body(
      `<div class="house-top">${first(radios('players', 'Players', `You and ${plural(rivals, 'computer rival')}`, players, [2, 3, 4, 5, 6, 7].map(n => [n, String(n)])))}
        <div class="field"><div class="field-name" id="f-rivals">${rivals > 1 ? 'Level of your rivals' : 'Level of your rival'}</div>
          <div class="field-hint" id="h-rivals">${!same ? 'Mixed' : rivals > 1 ? 'The same for everyone' : 'How well it plays'}</div>${
          still(seg('rivals', 'aria-labelledby="f-rivals" aria-describedby="h-rivals"', same ? used[0] : null, LEVELS))}</div>
        ${rivals > 1 ? `<button type="button" class="fold" data-do="each" aria-expanded="${each}" aria-controls="setup-levels"><b>Choose for each rival</b></button>` : ''}
        <ul class="levels" id="setup-levels"${each && rivals > 1 ? '' : ' hidden'}>${used.map(row).join('')}</ul>
        <button type="button" class="fold" data-do="colors"><b>Player colours</b></button></div>`,
      form(settings, { seed: nextSeed, more: still(radios('opening', 'First outposts', 'Two outposts and two roads', settings.opening, OPENINGS)) })) +
      foot(`<p class="progress">${begun() ? 'This ends the game on the table.' : 'Your choices are kept for next time.'}</p>`,
        button('begin', 'Start Game', 'clay', begun() ? '' : ' autofocus'));
  }

  IT.Dialogs.add('setup', {
    html: setup, look: 'setup', info: true, live: true, fits: () => !IT.game.state.online,
    draft: () => ({
      levels: [...IT.game.settings.levels], each: false,      // the rivals of the running game change only if a new one begins
      house: { set: (key, value) => IT.game.setSetting(key, value), reseed: () => { IT.game.reseed(); paint(entry('setup')); } }
    }),
    input,
    change(field) {
      const { name, value } = field, d = draft(), rival = +name.split('level-')[1], choice = picked(field, IT.game.settings.players);
      IT.Audio.playUI(field.type !== 'checkbox' ? 'select' : field.checked ? 'toggleOn' : 'toggleOff');
      if (name === 'rivals') d.levels.fill(value);
      else if (rival) d.levels[rival - 1] = value;
      else return IT.game.setSetting(...(choice || [name, value]));
      paint(entry('setup'));
    }
  }, {
    ...commands,
    each() { IT.Audio.playUI('click'); draft().each = !draft().each; paint(entry('setup')); },
    begin() {
      IT.Audio.playUI('confirm');
      IT.game.setSetting('levels', draft().levels);
      IT.game.newGame();
    }
  });

  /* ---- Who has which colour ---------------------------------------------------------------------------------------- */

  /* All colours for every player. Somebody else's can be chosen too: then the two swap. */
  function colors() {
    const { settings, state } = IT.game, now = IT.Themes.colorsOf(settings.colors), many = Math.max(settings.players, state.players.length);
    const name = seat => IT.SEATS[seat].name, whose = seat => (seat ? name(seat) + '’s' : 'yours');
    const swatch = (seat, c) => {
      const owner = now.indexOf(c.name), taken = owner >= 0 && owner < many && owner !== seat;
      return `<label class="swatch" style="--sw:${c.color};--si:${c.ink}"><input type="radio" name="color-${seat}" id="color-${seat}-${c.name}" value="${c.name}" aria-label="${c.name}${taken ? `, now ${whose(owner)}` : ''}"${
        owner === seat ? ' checked' : ''}><span aria-hidden="true">${owner === seat || taken ? `<svg viewBox="-8 -8 16 16">${IT.Themes.mark(owner, c.ink)}</svg>` : ''}</span></label>`;
    };
    return head('colors', 'Player colours') + body('<p>A colour that somebody has already is swapped. The mark of each player stays the same.</p>',
      `<ul class="palette">${IT.SEATS.slice(0, many).map((_, seat) => `<li>${crest(seat)}<div><b id="palette-${seat}">${name(seat)}</b> <small>${now[seat]}, ${IT.Themes.markName(seat)}</small>
        <div class="swatches" role="radiogroup" aria-labelledby="palette-${seat}">${IT.COLORS.map(c => swatch(seat, c)).join('')}</div></div></li>`).join('')}</ul>`) +
      foot(button('usual', 'Usual Colours', 'quiet'), button('close', 'Done'));
  }
  IT.Dialogs.add('colors', {
    html: colors, info: true, live: true, fits: () => IT.game.canSet('colors') && !IT.game.state.online,
    change({ name, value }) {
      IT.Audio.playUI('select');
      IT.game.setSetting('colors', IT.Themes.choose(IT.game.settings.colors, +name.split('-')[1], value));
    }
  }, {
    colors: () => IT.Dialogs.open('colors'),
    usual() { IT.Audio.playUI('confirm'); IT.game.setSetting('colors', null); }
  });

  IT.House = { form, input, picked, words };
})(globalThis.IT = globalThis.IT || {});
