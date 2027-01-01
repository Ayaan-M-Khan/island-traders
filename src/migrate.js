/* migrate.js: opens what earlier versions of the game have saved.
 *
 * Every saved game carries a version number. Each step below turns a game of one version into one of
 * the next, so an old game can take several steps. Whatever is not understood is left alone, and main.js
 * checks the result like any other save.
 *
 *   1 -> 2   the fifth resource was called fiber and came from flax meadows. Now it is sheep, from
 *            green pastures
 */
(function (IT) {
  'use strict';

  const VERSION = 2;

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
      return {
        ...s, version: 2,
        tiles: each(s.tiles, t => ({ ...t, terrain: t.terrain === 'fiber' ? 'sheep' : t.terrain })),
        supply: bundle(s.supply),
        players: each(s.players, p => ({ ...p, hand: bundle(p.hand) })),
        proposal: s.proposal && { ...s.proposal, give: bundle(s.proposal.give), get: bundle(s.proposal.get) },
        answers: entries(s.answers, ([id, said]) => [id, entries(said, ([offer, yes]) => [words(offer), yes])]),
        log: each(s.log, e => ({ ...e, text: words(e.text), ...(e.alt && { alt: entries(e.alt, ([id, text]) => [id, words(text)]) }) }))
      };
    }
  };

  /* A saved game in today's form. What is no game, or comes from a later version, is returned as it is. */
  function game(saved) {
    let s = saved;
    while (s && typeof s === 'object' && STEPS[s.version]) s = STEPS[s.version](s);
    return s;
  }

  IT.Migrate = { VERSION, game };
})(globalThis.IT = globalThis.IT || {});
