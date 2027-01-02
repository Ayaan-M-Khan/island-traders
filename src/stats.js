/* stats.js: what happened in a game, in numbers, and the charts that show it when the game is over.
 *
 * Rules.perform() hands every move to note(), which keeps the numbers in state.stats. Nothing in the rules reads them.
 * Online everybody gets a copy, so they hold only what everybody can see anyway: a card that changes hands in a raid is
 * left out, and points from Hidden Caches are added only with the winning move.
 *
 *   { since, time, rolls: [11 numbers, for 2 to 12],
 *     players: [{ got: { timber ... }, trades: { players, bank, ports, wrecks }, built: { road, outpost, haven, card },
 *                 points: [[turn, points] ...] }] }      only the turns in which the points changed
 *
 * `since` is the turn in which counting began. It is above 0 in a game that an older version began. `time` is how
 * long it has been played, in milliseconds. main.js counts that.
 *
 * 1 counting   2 what may be wrong with it   3 words   4 charts and tables
 */
(function (IT) {
  'use strict';

  const TRADES = [['players', 'Players'], ['bank', 'Bank'], ['ports', 'Ports'], ['wrecks', 'Wrecks']];
  const BUILT = [['road', 'Roads'], ['outpost', 'Outposts'], ['haven', 'Havens'], ['card', 'Cards']];
  const keys = list => list.map(([key]) => key);
  const zeros = names => Object.fromEntries(names.map(name => [name, 0]));

  /* ---- 1. Counting --------------------------------------------------------------------------------- */

  const fresh = (players, since = 0) => ({
    since, time: 0, rolls: Array(11).fill(0),
    players: [...Array(players)].map(() => ({ got: zeros(IT.RESOURCES), trades: zeros(keys(TRADES)), built: zeros(keys(BUILT)), points: [] }))
  });

  /* `events` are those of a move that has just been made. */
  function note(state, events) {
    const stats = state.stats = state.stats || fresh(state.players.length, Math.max(1, state.turn)), of = id => stats.players[id];
    for (const e of events) {
      if (e.type === 'roll') stats.rolls[e.dice[0] + e.dice[1] - 2]++;
      if (e.type === 'gain') for (const r of IT.RESOURCES) of(e.player).got[r] += e.gains[r] || 0;
      if (e.type === 'build') of(e.player).built[e.piece]++;
      if (e.type === 'buyCard') of(e.player).built.card++;
      if (e.type !== 'trade') continue;
      of(e.player).trades[e.with !== undefined ? 'players' : e.port !== undefined ? 'ports' : e.wreck !== undefined ? 'wrecks' : 'bank']++;
      if (e.with !== undefined) of(e.with).trades.players++;
    }
    for (const { id } of state.players) {
      const { visible, total } = IT.State.score(state, id), now = state.phase === 'over' ? total : visible, { points } = of(id), last = points[points.length - 1];
      if (last && last[0] === state.turn) last[1] = now;
      else if (!last || last[1] !== now) points.push([state.turn, now]);
    }
  }

  /* ---- 2. What may be wrong with it ------------------------------------------------------------------- */

  /* A saved game may be damaged, and one from another browser may hold anything. */
  const count = n => Number.isInteger(n) && n >= 0 && n < 1e6;
  const counts = (object, names) => !!object && names.every(name => count(object[name]));
  function sound(stats, players) {
    try {
      return count(stats.since) && Number.isFinite(stats.time) && stats.time >= 0 && stats.rolls.length === 11 && Array.from(stats.rolls).every(count) &&
        Array.isArray(stats.players) && stats.players.length === players && stats.players.every(p => counts(p.got, IT.RESOURCES) && counts(p.trades, keys(TRADES)) && counts(p.built, keys(BUILT)) &&
          Array.isArray(p.points) && p.points.length <= 5000 && p.points.every((at, i) => at.length === 2 && at.every(count) && (!i || at[0] > p.points[i - 1][0])));
    } catch (e) { return false; }
  }

  /* ---- 3. Words ------------------------------------------------------------------------------------------ */

  const escape = text => String(text).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const sum = list => list.reduce((n, v) => n + v, 0);
  /* How often this number should come up in so many rolls. */
  const expected = (number, rolls) => rolls * (6 - Math.abs(7 - number)) / 36;
  function duration(ms) {
    const min = Math.round(ms / 60000), h = Math.floor(min / 60);
    return min < 1 ? 'less than a minute' : h ? `${h} h ${min % 60} min` : min + ' min';
  }

  /* ---- 4. Charts and tables ---------------------------------------------------------------------------------- */

  /* Drawn 360 units wide, which is about the width of a phone. So letters have the size they say, and never less. */
  const W = 360, H = 190, LEFT = 24, BASE = 164, TOP = 18;
  const n1 = v => String(Math.round(v * 10) / 10);

  const table = (caption, heads, lines, more = '') => `<table class="stats turned${more}"><caption>${caption}</caption>
      <thead><tr><td></td>${heads.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
      <tbody>${lines.map(([first, ...rest]) => `<tr><th scope="row">${first}</th>${rest.map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  /* The same numbers for those who cannot see the chart, or want to know exactly. */
  const asTable = html => `<details class="chart-table"><summary>Show as a table</summary>${html}</details>`;
  const chart = (label, inside) => `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${inside}</svg>`;

  /* Lines across, at round numbers. */
  function grid(most, y) {
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(s => most / s <= 5) || Math.ceil(most / 5), lines = [];
    for (let v = 0; v <= most; v += step) lines.push(`<path class="chart-line${v ? '' : ' base'}" d="M${LEFT} ${n1(y(v))}H${W - 2}"/><text x="${LEFT - 5}" y="${n1(y(v) + 4)}" text-anchor="end">${v}</text>`);
    return lines.join('');
  }

  function rolls(stats) {
    const all = sum(stats.rolls), hopes = stats.rolls.map((_, i) => expected(i + 2, all)), most = Math.max(1, ...stats.rolls, ...hopes);
    const y = v => BASE - v / most * (BASE - TOP), slot = (W - LEFT) / 11, wide = 20;
    const bars = stats.rolls.map((times, i) => {
      const x = LEFT + slot * i + (slot - wide) / 2, top = y(times), r = Math.min(4, BASE - top), at = y(hopes[i]);
      return `<g><title>${i + 2}: rolled ${times} times, ${n1(hopes[i])} expected</title><path d="M${n1(x - 5)} ${TOP - 14}h${wide + 10}V${BASE}h-${wide + 10}z" fill="transparent"/>` +
        (times ? `<path class="chart-bar" d="M${n1(x)} ${BASE}V${n1(top + r)}q0-${n1(r)} ${n1(r)}-${n1(r)}h${n1(wide - 2 * r)}q${n1(r)} 0 ${n1(r)} ${n1(r)}V${BASE}z"/>` : '') +
        `<path class="chart-hope" d="M${n1(x - 3)} ${n1(at)}h${wide + 6}"/>` +
        `<text class="chart-value" x="${n1(x + wide / 2)}" y="${n1(Math.min(top, at) - 5)}" text-anchor="middle">${times}</text><text x="${n1(x + wide / 2)}" y="${BASE + 17}" text-anchor="middle">${i + 2}</text></g>`;
    }).join('');
    const often = stats.rolls.indexOf(Math.max(...stats.rolls)) + 2;
    return `<h3>Numbers rolled</h3><p class="chart-key"><span><i class="key-bar"></i>Rolled</span><span><i class="key-hope"></i>Expected in ${all} rolls</span></p>` +
      (all ? chart(`How often each number was rolled. ${often} came most often, ${stats.rolls[often - 2]} times in ${all} rolls. The table below has all numbers.`, grid(most, y) + bars) +
        asTable(table('Numbers rolled', ['Rolled', 'Expected'], stats.rolls.map((times, i) => [i + 2, times, n1(hopes[i])]), ' three')) : '<p class="chart-none">Nobody rolled the dice.</p>');
  }

  /* `players`: [{ name, color, ink }], one for each seat. A light line has a dark one below it, and at its end stands
   * the mark of the seat. Where lines run together each is moved a little. */
  function course(stats, players, turns) {
    const from = Math.min(...stats.players.map(p => (p.points.length ? p.points[0][0] : 0))), last = Math.max(turns, from + 1);
    const most = Math.max(2, ...stats.players.flatMap(p => p.points.map(at => at[1]))), right = W - 22;
    const x = turn => LEFT + (turn - from) / (last - from) * (right - LEFT), y = v => BASE - v / most * (BASE - TOP);
    const end = p => (p.points.length ? p.points[p.points.length - 1][1] : 0), middle = (players.length - 1) / 2;
    const lines = stats.players.map((p, id) => {
      const aside = (id - middle) * 1.1;
      const d = p.points.map(([turn, points], i) => (i ? `H${n1(x(turn))}V${n1(y(points) + aside)}` : `M${n1(x(turn))} ${n1(y(points) + aside)}`)).join('') + `H${n1(right)}`;
      return p.points.length ? `<g><title>${escape(players[id].name)}: ${end(p)} points at the end</title><path d="${d}" stroke="var(--ink)" stroke-width="3.8"/><path d="${d}" stroke="${players[id].color}" stroke-width="2.2"/></g>` : '';
    }).join('');
    // The marks at the end keep their distance, from the lowest upwards, and are then pushed back below the top.
    const order = stats.players.map((p, id) => ({ id, at: y(end(p)) })).sort((a, b) => b.at - a.at), GAP = 15;
    order.forEach((o, i) => { if (i) o.at = Math.min(o.at, order[i - 1].at - GAP); });
    [...order].reverse().forEach((o, i, up) => { o.at = Math.max(o.at, i ? up[i - 1].at + GAP : TOP - 8); });
    const ends = order.map(({ id, at }) => `<g transform="translate(${right + 11} ${n1(at)})"><circle r="6.9" fill="${players[id].color}" stroke="${players[id].ink === '#ffffff' ? players[id].color : '#213c3d'}" stroke-width="1"/>${IT.Themes.mark(id, players[id].ink)}</g>`).join('');
    const steps = [...new Set([0, .25, .5, .75, 1].map(part => Math.round(from + part * (last - from))))];
    const axis = steps.map(turn => `<text x="${n1(x(turn))}" y="${BASE + 17}" text-anchor="middle">${turn || 'Start'}</text>`).join('');
    /* What a player had after a turn is the last entry up to it. */
    const had = (p, turn) => (p.points.filter(at => at[0] <= turn).pop() || [0, 0])[1];
    const every = Math.max(1, Math.ceil((last - from) / 15)), rows = [];
    for (let turn = from; turn < last; turn += every) rows.push(turn);
    rows.push(last);
    return `<h3>Points turn by turn</h3><p class="chart-key">${players.map((p, id) => `<span><i class="key-seat">${seat(id, p)}</i>${escape(p.name)}</span>`).join('')}</p>` +
      chart(`The points of each player turn by turn. At the end: ${players.map((p, id) => `${escape(p.name)} ${end(stats.players[id])}`).join(', ')}. The table below has the way there.`,
        grid(most, y) + axis + `<g fill="none" stroke-linejoin="round" stroke-linecap="round">${lines}</g>` + ends) +
      '<p class="chart-note">Turns from left to right. Points from Hidden Caches are added at the end.</p>' +
      asTable(table('Points after each turn', players.map(p => escape(p.name)), rows.map(turn => [turn ? 'Turn ' + turn : 'Start', ...stats.players.map(p => had(p, turn))])));
  }
  const seat = (id, p) => `<svg viewBox="-8 -8 16 16" aria-hidden="true" focusable="false"><circle r="7.2" fill="${p.color}" stroke="${p.ink === '#ffffff' ? p.color : '#213c3d'}" stroke-width="1"/>${IT.Themes.mark(id, p.ink)}</svg>`;

  /* Everything about one game. `stats` must be sound. */
  function html(stats, players, turns) {
    const { svg } = IT.Icons, who = id => `<i class="key-seat">${seat(id, players[id])}</i>${escape(players[id].name)}`;
    const rows = (key, names) => stats.players.map((p, id) => [who(id), ...names.map(name => p[key][name]), ...(key === 'got' ? [`<b>${sum(Object.values(p.got))}</b>`] : [])]);
    const late = stats.since ? `<p class="chart-note late">This game was begun with an earlier version that did not count. What happened before turn ${stats.since} is missing here.</p>` : '';
    return `${late}<div class="result-tables charts"><section class="paper">${rolls(stats)}</section><section class="paper">${course(stats, players, turns)}</section>
      <div class="paper">${table('Resources earned <small>from tiles and cards</small>', [...IT.RESOURCES.map(r => `${svg(r)}<span class="kind">${IT.RES_INFO[r].name}</span>`), `${svg('hand')}<span class="kind">All</span>`], rows('got', IT.RESOURCES), ' six')}</div>
      <div class="paper">${table('Trades', TRADES.map(([, name]) => name), rows('trades', keys(TRADES)))}${table('Built and bought', BUILT.map(([key, name]) => svg(key) + name), rows('built', keys(BUILT)))}</div></div>`;
  }
  const missing = '<p class="chart-note late">This game was played with an earlier version that did not count, so there are no statistics.</p>';

  IT.Stats = { fresh, note, sound, expected, duration, html, missing, escape };
})(globalThis.IT = globalThis.IT || {});
