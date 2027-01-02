/* history.js: the games that were finished in this browser, and the dialog that lists them.
 *
 * main.js calls add() whenever it sees a game that is over. The same one may come by again, after a reload for
 * example, so every game has a name made of what cannot happen twice. The list is in localStorage, the latest first, and
 * keeps only the last KEEP games. Nothing of it leaves the browser.
 */
(function (IT) {
  'use strict';

  const KEY = 'island-traders-history', KEEP = 30;
  const { escape, duration } = IT.Stats;
  const { head, body, foot, button, plural, paint, entry, draft } = IT.Dialogs.parts;

  const whole = n => Number.isInteger(n) && n >= 0 && n < 1e6;
  /* It has lain in the browser for a while, so take nothing for granted. */
  const sound = g => !!g && typeof g.id === 'string' && Number.isFinite(g.at) && Math.abs(g.at) < 8e15 && Number.isFinite(g.time) && g.time >= 0 && whole(g.turns) && whole(g.tiles) && whole(g.goal) && typeof g.island === 'string' &&
    Array.isArray(g.players) && g.players.length > 1 && g.players.length <= IT.SEATS.length && g.players.every(p => !!p && typeof p.name === 'string' && whole(p.points) &&
      [p.color, p.ink].every(c => /^#[0-9a-f]{6}$/.test(c))) && !!g.players[g.winner] && (g.stats === null || IT.Stats.sound(g.stats, g.players.length));

  function list() {
    try {
      const all = JSON.parse(localStorage.getItem(KEY));
      return Array.isArray(all) ? all.filter(sound).slice(0, KEEP) : [];
    } catch (e) { return []; }
  }
  function store(all) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) { /* no storage, or it is full: play on without */ }
  }

  function add(state, seat) {
    if (state.phase !== 'over' || state.lesson) return;
    const { stats = null, turn, winner, boardSeed, settings } = state, all = list();
    const id = [boardSeed, turn, winner, stats ? stats.rolls.join('.') : ''].join('-');
    if (all.some(g => g.id === id)) return;
    const { name = 'Custom' } = IT.MAPS[settings.map === 'auto' || !settings.map ? IT.SUITS[state.players.length] : settings.map] || {};
    store([{
      id, at: Date.now(), time: IT.game.played, turns: turn, winner, seat, online: !!state.online, goal: state.limits.goal,
      island: settings.board === 'charted' ? 'Charted' : name, tiles: state.tiles.length, stats,
      players: state.players.map(p => ({ name: p.name, points: IT.State.score(state, p.id).total, color: IT.SEATS[p.id].color, ink: IT.SEATS[p.id].ink }))
    }, ...all].slice(0, KEEP));
  }

  /* ---- The dialog ---------------------------------------------------------------------------------------- */

  const when = at => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at);
  const title = g => (g.winner === g.seat ? 'You won' : escape(g.players[g.winner].name) + ' won');

  function game(g, i, open) {
    const order = g.players.map((p, id) => ({ ...p, id })).sort((a, b) => (b.id === g.winner) - (a.id === g.winner) || b.points - a.points);
    const people = g.players.map((p, id) => ({ ...p, name: id === g.seat ? 'You' : p.name }));
    return `<li><button type="button" class="fold played" id="played-${i}" data-do="played:${i}" aria-expanded="${open}"><b>${title(g)}</b><small>${when(g.at)}${g.time ? ' · ' + duration(g.time) : ''}</small>
        <span class="played-facts">${order.map(p => `<span>${escape(people[p.id].name)} <b>${p.points}</b></span>`).join('')}</span>
        <small>${g.island} island, ${plural(g.tiles, 'tile')} · ${plural(g.turns, 'turn')} · goal ${g.goal}${g.online ? ' · online' : ''}</small></button>
      ${open ? `<div class="played-stats">${g.stats ? IT.Stats.html(g.stats, people, g.turns) : IT.Stats.missing}</div>` : ''}</li>`;
  }

  function history() {
    const all = list(), { open = -1, sure } = draft();
    return head('history', 'Finished games') + body(all.length ? `<ul class="games">${all.map((g, i) => game(g, i, i === open)).join('')}</ul>`
      : '<p class="games-none">No finished game yet. When somebody has won, the game appears here with its statistics.</p>') +
      foot(`<p class="progress" role="status">${sure ? 'This cannot be undone.' : all.length ? `The last ${KEEP} games are kept, in this browser only` : ''}</p>`,
        !all.length ? '' : sure ? button('forget', 'Yes, Clear the List', 'clay') : button('forget-ask', 'Clear the List', 'quiet'), button('close', 'Done'));
  }

  const again = () => paint(entry('history'));
  IT.Dialogs.add('history', { html: history, look: 'games-dialog', info: true, live: true, draft: () => ({}), fits: () => true }, {
    history: () => IT.Dialogs.open('history'),
    played(i) { IT.Audio.playUI('click'); const d = draft(); d.open = d.open === +i ? -1 : +i; d.sure = false; again(); },
    'forget-ask'() { IT.Audio.playUI('click'); draft().sure = true; again(); },
    forget() { IT.Audio.playUI('confirm'); store([]); Object.assign(draft(), { open: -1, sure: false }); again(); }
  });

  IT.History = { add, list, KEEP };
})(globalThis.IT = globalThis.IT || {});
