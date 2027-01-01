/* migrate.js: opens what earlier versions of the game have saved.
 *
 * Every saved game carries a version number. Each step below turns a game of one version into one of
 * the next, so an old game can take several steps. Whatever is not understood is left alone, and main.js
 * checks the result like any other save.
 *
 *   1 -> 2   the fifth resource was called fiber and came from flax meadows. Now it is sheep, from
 *            green pastures. And there was one difficulty for all computer players. Now every player has
 *            a level
 *   2 -> 3   islands can have more than 19 tiles, and ports and wrecks on their shores. The goal and the number
 *            of pieces and cards are part of the game. The balanced and the random island are one kind now,
 *            with switches
 *
 * The settings and an online room are kept in places of their own, so they have steps of their own.
 */
(function (IT) {
  'use strict';

  const VERSION = 3;

  /* The log and the remembered offers are sentences. Names of resources have small letters there. */
  const words = text => (typeof text !== 'string' ? text
    : text.replace(/\bfiber\b/g, 'sheep').replace(/\bflax meadow\b/g, 'green pasture'));

  /* { timber: 2, fiber: 1 }, such as a hand, the supply or one side of an offer. */
  function bundle(cards) {
    if (!cards || cards.fiber === undefined) return cards;
    const { fiber, ...rest } = cards;
    return { ...rest, sheep: fiber + (rest.sheep || 0) };
  }

  const each = (list, change) => (Array.isArray(list) ? list.map(x => (x ? change(x) : x)) : list);
  const entries = (object, change) => (object ? Object.fromEntries(Object.entries(object).map(change)) : object);

  const STEPS = {
    1(s) {
      const { difficulty = 'normal', ...settings } = s.settings || {};
      return {
        ...s, version: 2, settings,
        tiles: each(s.tiles, t => ({ ...t, terrain: t.terrain === 'fiber' ? 'sheep' : t.terrain })),
        supply: bundle(s.supply),
        players: each(s.players, p => ({ ...p, hand: bundle(p.hand), level: p.human ? 'normal' : difficulty })),
        proposal: s.proposal && { ...s.proposal, give: bundle(s.proposal.give), get: bundle(s.proposal.get) },
        answers: entries(s.answers, ([id, said]) => [id, entries(said, ([offer, yes]) => [words(offer), yes])]),
        log: each(s.log, e => ({ ...e, text: words(e.text), ...(e.alt && { alt: entries(e.alt, ([id, text]) => [id, words(text)]) }) }))
      };
    },
    2(s) {
      return {
        ...s, version: 3, settings: house(s.settings), ports: [], wrecks: [],
        limits: { goal: 10, supply: 19, pieces: { road: 15, outpost: 5, haven: 4 }, deck: { scout: 8, builder: 4, surge: 4, guard: 4, marketday: 3, cache: 4 } }
      };
    }
  };

  /* The island of version 2 was 'balanced', 'random' or 'charted'. */
  function house(settings) {
    const { board, ...rest } = settings || {};
    if (!['balanced', 'random', 'charted'].includes(board)) return settings;
    const even = board !== 'random';
    return { ...rest, board: board === 'charted' ? 'charted' : 'shuffled', ...(board !== 'charted' && { apart: even, fair: even }) };
  }

  /* A saved game in today's form. What is no game, or comes from a later version, is returned as it is. */
  function game(saved) {
    let s = saved;
    while (s && typeof s === 'object' && STEPS[s.version]) s = STEPS[s.version](s);
    return s;
  }

  /* The settings carry no number, but only those of version 1 have a difficulty. */
  function settings(saved) {
    if (!saved) return saved;
    if (!saved.difficulty) return house(saved);
    const { difficulty, ...rest } = house(saved);
    return { ...rest, levels: Array(6).fill(difficulty) };
  }

  /* What the page of a host keeps for a reload. In version 1 it had no number, and when a game began the computer
   * got every free seat. */
  function room(kept) {
    if (!kept || kept.role !== 'host' || kept.version === VERSION) return kept;
    if (kept.version === 2) return { ...kept, version: VERSION, settings: house(kept.settings), state: game(kept.state) };
    const { levels, ...house } = settings(kept.settings) || {};
    let bots = 0;
    return {
      ...kept, version: VERSION, settings: { ...house, fill: true }, levels, state: game(kept.state),
      seats: each(kept.seats, s => (s.kind === 'computer' ? { ...s, place: bots++ } : s))
    };
  }

  IT.Migrate = { VERSION, game, settings, room };
})(globalThis.IT = globalThis.IT || {});
