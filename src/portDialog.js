/* portDialog.js: what a port or a shipwreck on the map has to say when you point at it.
 *
 * It explains the rate, who has access and how to get it. At a wreck you can trade right here. The trade
 * dialog borrows wrecks() to list the offers in reach.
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
      access(owner === undefined ? [] : [owner], who),
      note(`${whereabouts(ends)} Without a port the market takes ${IT.MARKET_RATE} ${kind === 'any' ? 'of a kind' : low(kind)} for 1 other card.`)) +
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

  IT.PortDialog = { wrecks };
})(globalThis.IT = globalThis.IT || {});
