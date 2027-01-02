/* portDialog.js: what a port or a shipwreck on the map has to say when you point at it.
 *
 * It explains the rate, who has access and how to get it. At a wreck you can trade right here. The trade
 * dialog borrows wrecks() to list the offers in reach, and explain() for the small pictures that say what ports and trade
 * links are. The rules and the tutorial show the same pictures.
 */
(function (IT) {
  'use strict';

  const S = IT.State, { topoOf } = IT.Board, { svg } = IT.Icons;
  const { head, body, foot, button, off, escape, list, line, act, tell, entry, paint } = IT.Dialogs.parts;
  const game = () => IT.game.state, seat = () => IT.game.seat, low = r => IT.RES_INFO[r].name.toLowerCase();
  const nameOf = id => (id === seat() ? 'you' : escape(game().players[id].name));
  const crest = id => `<span class="seat" style="--pc:${IT.SEATS[id].color}">${svg('outpost')}</span>`;

  let place = { kind: 'port', index: 0 };      // what the dialog is about

  /* A number of cards of one kind, or of any. */
  const pile = (n, r) => `<div class="quay-pile"${r ? ` style="--rc:${IT.RES_INFO[r].color}"` : ''}><span class="quay-pic">${r ? svg(r)
    : '<svg class="icon" viewBox="-8 -8 16 16" aria-hidden="true" focusable="false"><use href="#pt-any"/></svg>'}</span><b>${n}</b><span>${r ? low(r) : 'of a kind'}</span></div>`;
  const swap = (give, get) => `<div class="quay-swap"><div><b>You give</b>${give}</div>${svg('trade')}<div><b>You take</b>${get}</div></div>`;

  /* The same ship as on the map, on a piece of sea. */
  function scene(pictures, color) {
    return `<svg class="quay-scene" viewBox="-60 -44 120 60" aria-hidden="true" focusable="false"${color ? ` style="--pc:${color}"` : ''}>
      <rect x="-300" y="-60" width="600" height="120" fill="#bfe6ee"/><path d="M-300-9Q-250-15-200-9T-100-9T0-9T100-9T200-9T300-9V60H-300z" fill="#4ba3c2"/>
      <path d="M-58 7q4 2.500 8 0t8 0M28-3q4 2.500 8 0t8 0M36 10q4 2.500 8 0t8 0" fill="none" stroke="#fff" stroke-width="1.300" stroke-linecap="round" opacity=".6"/>
      <g class="port-ship">${pictures.map(id => `<use href="#pt-${id}"/>`).join('')}</g></svg>`;
  }

  /* ---- Small pictures that explain. They hang on words, so they are hidden from screen readers ---------- */

  const at = (r, x, y, size) => `<use href="#i-${r}" x="${x}" y="${y}" width="${size}" height="${size}"/>`;
  const drawing = (w, h, inside, color = IT.SEATS[seat()].color) => `<svg class="explain-art" viewBox="0 0 ${w} ${h}" aria-hidden="true" focusable="false" style="--pc:${color}">${inside}</svg>`;
  const words = (x, y, text) => `<text x="${x}" y="${y}" text-anchor="middle" fill="#213c3d" font-family="Georgia, serif" font-weight="700" font-size="17">${text}</text>`;

  /* A port from above: its two corners, a building at one of them, the dock and the ship. */
  /* owner: a seat, or null for nobody. */
  function reach({ kind = 'sheep', owner = seat(), color } = {}) {
    const nobody = owner === null, free = (x, y) => `<circle cx="${x}" cy="${y}" r="8" fill="#fffdf7" stroke="#213c3d" stroke-width="2" stroke-dasharray="3.500 2.500"/>`;
    return drawing(180, 112, `<rect width="180" height="112" rx="12" fill="#7cc4da"/><path d="M0 0H180V12L120 34H60L0 12z" fill="#f2dfae" stroke="#fffdf7" stroke-width="4"/><path d="M14 0H166L116 25H64z" fill="#8fc06a"/>
      <use href="#pt-dock" x="90" y="31"/><g transform="translate(64 99)"><use href="#pt-${kind === 'any' ? 'brig' : 'sloop'}"/><use href="#pt-${kind === 'any' ? 'brig' : 'sloop'}-${nobody ? 'furled' : 'sails'}"/></g>
      <g transform="translate(132 82)"><rect x="-27" y="-14" width="54" height="28" rx="9" fill="#fff6dd" stroke="${nobody ? '#3d2817' : 'var(--pc)'}" stroke-width="3"/>
      ${words(-9, 6, IT.PORT_RATE[kind === 'any' ? 'any' : 'own'] + ':1')}${kind === 'any' ? '<use href="#pt-any" x="15" y="0"/>' : at(kind, 6, -9, 18)}</g>
      ${nobody ? free(60, 34) : at('outpost', 43, 13, 34)}${free(120, 34)}`, color || (nobody ? undefined : IT.SEATS[owner].color));
  }
  /* What the two kinds of port take: three of the same, or two of the one they want. */
  const sheet = (x, y, inside) => `<rect x="${x}" y="${y}" width="27" height="36" rx="5" fill="#fffdf7" stroke="#b79f72" stroke-width="1.500"/>${inside}`;
  const any = (x, y) => sheet(x, y, `<text x="${x + 13.5}" y="${y + 25}" text-anchor="middle" fill="#4a6062" font-family="Georgia, serif" font-weight="700" font-size="20">?</text>`);
  const row = (y, rate, r, n) => words(23, y + 24, rate + ':1') + [...Array(n)].map((_, i) => sheet(46 + i * 24, y, at(r, 50 + i * 24, y + 9, 19))).join('') +
    `<path d="M127 ${y + 18}h13m-5-5l5 5-5 5" fill="none" stroke="#213c3d" stroke-width="2.500" stroke-linecap="round" stroke-linejoin="round"/>` + any(147, y);
  const rates = () => drawing(180, 112, `<rect width="180" height="112" rx="12" fill="#e7f3ed"/>${row(14, IT.PORT_RATE.any, 'timber', 3)}${row(62, IT.PORT_RATE.own, 'sheep', 2)}`);
  /* A link joins you and whoever you have traded with: the market, or a rival, who then gets one too. */
  function link() {
    const chain = (y, end) => `${at('outpost', 14, y, 32)}<path d="M52 ${y + 17}H128" stroke="#213c3d" stroke-width="2.500" stroke-dasharray="5 4"/><circle cx="90" cy="${y + 17}" r="16" fill="#fffdf7" stroke="#e5b85f" stroke-width="2.500"/><g color="#213c3d">${at('link', 79, y + 6, 22)}</g>${end}`;
    return drawing(180, 112, `<rect width="180" height="112" rx="12" fill="#e7f3ed"/>${chain(12, `<g color="#213c3d">${at('trade', 136, 13, 30)}</g>`)}${chain(64, `<g style="--pc:${IT.SEATS[seat() === 1 ? 0 : 1].color}">${at('outpost', 135, 64, 32)}</g>`)}`);
  }
  const art = { reach, rates, link };

  const SAY = {
    reach: '<b>Whose port is it?</b> It belongs to whoever builds an outpost or a haven at one of its two corners. Nobody else can use it.',
    rates: () => `<b>${IT.PORT_RATE.any}:1</b> means: give ${IT.PORT_RATE.any} cards of one kind, whichever you like, and take 1 of your choice. <b>${IT.PORT_RATE.own}:1</b> is cheaper, but only for the resource on its sign.`,
    link: () => `<b>A trade link</b> is a point of contact that you keep for good. The first market trade of your turn earns one, and the first trade with each rival earns one for both of you. ${IT.LINKS_FOR_RATE} links: the market takes ${IT.MARKET_RATE_LINKED}:1.`
  };
  const figure = name => `<figure class="explain">${art[name]()}<figcaption>${typeof SAY[name] === 'function' ? SAY[name]() : SAY[name]}</figcaption></figure>`;
  /* For the trade dialog, folded up. It stays as it is when the dialog is painted again, or it would close each time. */
  const explain = () => `<details class="explain-all" data-still="explain"><summary>How ports and trade links work</summary><div class="figures-row">${['reach', 'rates', 'link'].map(figure).join('')}</div></details>`;

  function whereabouts({ a, b }) {
    const [one, other] = [a, b].map(v => IT.Render.describe(game(), 'outpost', v).replace('Outpost ', ''));
    return `One corner is ${one}, the other ${other}.`;
  }
  const note = text => `<p class="quay-note">${text}</p>`;
  const access = (ids, text) => `<div class="quay-access">${ids.map(crest).join('')}<p>${text}</p></div>`;

  function port({ edge, kind }, index) {
    const s = game(), ends = topoOf(s).edges[edge], [owner] = IT.PortArt.usersOf(s, 'port', index), mine = owner === seat(), ship = kind === 'any' ? 'brig' : 'sloop';
    const { name } = IT.PortArt.words(s, 'port', index, seat()), rate = IT.PORT_RATE[kind === 'any' ? 'any' : 'own'], own = kind === 'any' ? 'any one kind' : low(kind);
    const free = [ends.a, ends.b].some(v => S.spacingOk(s, v)), not = mine && IT.Rules.help.mainPhase(s, { player: seat() });
    const who = mine ? `This port is open to you. Your best rate applies by itself whenever you trade ${kind === 'any' ? '' : low(kind) + ' '}at the market.`
      : owner !== undefined ? `Only ${nameOf(owner)} can trade here. No other building fits at this port.`
        : free ? 'Nobody trades here yet. Build an outpost at one of its two corners and the port is yours for the rest of the game.'
          : 'Nobody trades here, and the buildings next to it leave no room for one more.';
    return head('port', name) + body(scene([ship, ship + (mine || owner !== undefined ? '-sails' : '-furled')], owner === undefined ? null : IT.SEATS[owner].color),
      swap(pile(rate, kind === 'any' ? null : kind), '<div class="quay-pile"><b>1</b><span>of your choice</span></div>'),
      `<div class="quay-access">${reach({ kind, owner: owner ?? null })}<p>${who}</p></div>`,
      note(`<b>${rate}:1</b> means: ${rate} ${kind === 'any' ? 'cards of one kind' : low(kind)} for 1 card of your choice. Without a port the market takes ${IT.MARKET_RATE} ${kind === 'any' ? 'of a kind' : low(kind)}. ${whereabouts(ends)}`)) +
      (mine ? foot(line('progress', not ? escape(not) : `You can trade ${own} now.`, 'port'), button('go:trade', 'Open trade', 'deep2', off(not))) : '');
  }

  const refusal = i => IT.Rules.validate(game(), { type: 'wreckTrade', player: seat(), wreck: i });
  const offer = ({ give, get }) => `${give.n} ${low(give.res)} for ${get.n} ${low(get.res)}`;

  function wreck({ edge, give, get, done }, index) {
    const s = game(), ids = IT.PortArt.usersOf(s, 'wreck', index), mine = ids.includes(seat()), not = refusal(index);
    const who = ids.length ? `Open to ${list.format(ids.map(nameOf))}.` : 'Nobody reaches this wreck yet.';
    const used = done.length ? ` Traded in this round: ${list.format(done.map(nameOf))}.` : '';
    return head('port', 'Shipwreck') + body(scene(['wreck']), swap(pile(give.n, give.res), pile(get.n, get.res)), access(ids, who + used),
      note(`${mine ? '' : `To reach it, build a road, an outpost or a haven at one of its two corners. ${whereabouts(topoOf(s).edges[edge])} `
      }Everybody can trade here once per round. Each new round brings another offer.`)) +
      foot(line('progress', not ? escape(not) : 'It counts as your market trade for trade links.', 'port'), button('wreck:' + index, `Trade ${offer(s.wrecks[index])}`, 'deep2', off(not)));
  }

  const html = () => (place.kind === 'port' ? port : wreck)(game()[place.kind + 's'][place.index], place.index);

  IT.Dialogs.add('port', {
    html, look: 'small quay', info: true, live: true,
    fits: () => !!(game()[place.kind + 's'] || [])[place.index],
    again: () => paint(entry('port')),
    closed: () => IT.Render.dim()      // its light on the map goes out
  }, {
    wreck(i) {
      const where = entry('trade') ? 'market' : 'port', { get } = game().wrecks[i], { links } = game().players[seat()];
      act({ type: 'wreckTrade', wreck: +i }, where, () =>
        tell(`You took ${get.n} ${low(get.res)}${game().players[seat()].links > links ? ' and earned a trade link' : ''}.`, where));
    }
  });

  IT.PortArt.inspect = (kind, index) => { place = { kind, index }; IT.Dialogs.open('port'); };

  /* For the trade dialog: the wrecks that you reach, each with a button. Empty without any. */
  function wrecks() {
    const ids = S.wrecksOf(game(), seat());
    return !ids.length ? '' : `<div class="wreck-offers"><h4>Shipwrecks you reach</h4><ul>${ids.map(i => {
      const not = refusal(i), { give, get } = game().wrecks[i];
      return `<li><span>${svg(give.res)}<b>${give.n}</b>${svg('trade')}${svg(get.res)}<b>${get.n}</b></span><small>${not ? escape(not) : offer(game().wrecks[i])}</small>${
        button('wreck:' + i, 'Trade', 'quiet', off(not) + ` aria-label="Shipwreck: trade ${offer(game().wrecks[i])}"`)}</li>`;
    }).join('')}</ul></div>`;
  }

  IT.PortDialog = { wrecks, art, figure, explain };
})(globalThis.IT = globalThis.IT || {});
