/* trading.js: the market, player-to-player offers, and trade links.
 *
 * Offers are a short conversation held in state.proposal:
 *   proposeTrade -> each rival asked answers with replyTrade -> the proposer picks one
 *   accepted reply with closeTrade, or walks away with cancelTrade.
 *
 * Trade links measure your trading network. The first market trade of a turn earns a link,
 * and so does the first trade between two players in a turn (one link each). Limiting it
 * to the first stops anyone farming links by swapping the same card back and forth.
 *
 * Ports only make the market cheaper: marketRate() in gameState.js always finds the best rate. Shipwrecks
 * have an offer of their own, which each player who reaches one may take once in every round.
 */
(function (IT) {
  'use strict';

  const S = IT.State, { actions, help } = IT.Rules, { topoOf } = IT.Board;
  const { say, who, log, cardName, listCards, pay, collect, bundleSize, mainPhase } = help;

  /* An offer in words, "2 timber for 1 ore". The same cards always give the same words. */
  const terms = offer => listCards(offer.give) + ' for ' + listCards(offer.get);

  /* What has this player said to these very terms before in this turn? undefined means nothing
   * yet. Computer players stick to it, so asking again does not change their mind. */
  const MOST = 30;        // offers in one turn. Every answer is remembered, so there has to be an end
  const answerTo = (state, id, offer) => state.answers?.[id]?.[terms(offer)];

  function earnLink(state, key, ids) {
    if (state.tradedThisTurn[key]) return;
    state.tradedThisTurn[key] = true;
    for (const id of ids) state.players[id].links++;
  }

  /* The wrecks that this player reaches with a building or a road, as places in state.wrecks. */
  S.wrecksOf = (state, id) => state.wrecks.flatMap(({ edge }, i) => {
    const { vertices, edges } = topoOf(state), { a, b } = edges[edge];
    const mine = v => (state.buildings[v] && state.buildings[v].player === id) || vertices[v].edges.some(e => state.roads[e] === id);
    return mine(a) || mine(b) ? [i] : [];
  });

  /* The port that gives this player the market rate for `res`, or undefined if it comes from somewhere else. */
  function portFor(state, id, res) {
    if (state.marketDay && state.current === id) return undefined;
    const mine = S.portsOf(state, id), of = kind => mine.find(i => state.ports[i].kind === kind);
    return of(res) ?? of('any');
  }
  const portName = kind => (kind === 'any' ? 'trading' : cardName(kind)) + ' port';

  actions.marketTrade = {
    validate(state, a) {
      const gate = mainPhase(state, a);
      if (gate) return gate;
      if (!IT.RESOURCES.includes(a.give) || !IT.RESOURCES.includes(a.get)) return 'Choose what to give and what to take.';
      if (a.give === a.get) return 'Choose two different resources.';
      const rate = S.marketRate(state, a.player, a.give);
      if (state.players[a.player].hand[a.give] < rate) return 'The market wants ' + rate + ' ' + cardName(a.give) + ' for that.';
      return state.supply[a.get] > 0 ? null : 'The market has no ' + cardName(a.get) + ' left.';
    },
    apply(state, a, emit) {
      const rate = S.marketRate(state, a.player, a.give), port = portFor(state, a.player, a.give);
      pay(state, a.player, { [a.give]: rate });
      collect(state, a.player, a.get, 1);
      earnLink(state, 'market', [a.player]);
      log(state, a.player, say(state, a.player, 'traded ') + rate + ' ' + cardName(a.give) + ' for 1 ' + cardName(a.get) +
        ' at the ' + (port === undefined ? 'market' : portName(state.ports[port].kind)) + '.', 'trade');
      emit('trade', { player: a.player, ...(port === undefined ? {} : { port }) });
    }
  };

  /* action: { wreck: place in state.wrecks }. The offer itself is in the state. */
  actions.wreckTrade = {
    validate(state, a) {
      const gate = mainPhase(state, a);
      if (gate) return gate;
      const wreck = Number.isInteger(a.wreck) && state.wrecks[a.wreck];
      if (!wreck) return 'There is no such shipwreck.';
      if (!S.wrecksOf(state, a.player).includes(a.wreck)) return 'You need a road or a building at one of its two corners.';
      if (wreck.done.includes(a.player)) return 'You have traded here in this round. The next round brings a new offer.';
      const { give, get } = wreck, missing = help.missingText(state.players[a.player], { [give.res]: give.n });
      if (missing) return missing;
      return state.supply[get.res] >= get.n ? null : 'There is not enough ' + cardName(get.res) + ' left in the supply.';
    },
    apply(state, a, emit) {
      const { give, get, done } = state.wrecks[a.wreck];
      pay(state, a.player, { [give.res]: give.n });
      collect(state, a.player, get.res, get.n);
      done.push(a.player);
      earnLink(state, 'market', [a.player]);
      log(state, a.player, say(state, a.player, 'traded ') + terms({ give: { [give.res]: give.n }, get: { [get.res]: get.n } }) + ' at a shipwreck.', 'trade');
      emit('trade', { player: a.player, wreck: a.wreck });
    }
  };

  /* action: { give: bundle, get: bundle, to: [player ids] } seen from the proposer. */
  actions.proposeTrade = {
    validate(state, a) {
      const gate = mainPhase(state, a);
      if (gate) return gate;
      if (state.proposalsMade >= MOST) return `You have made ${MOST} offers in this turn. That has to be enough.`;
      const g = bundleSize(a.give), t = bundleSize(a.get);
      if (!(g > 0) || !(t > 0)) return 'Put at least one card on each side.';
      if (IT.RESOURCES.some(r => a.give[r] && a.get[r])) return 'The same resource cannot be on both sides.';
      if (!S.canAfford(state.players[a.player], a.give)) return 'You do not hold those cards.';
      if (!Array.isArray(a.to) || !a.to.length || new Set(a.to).size !== a.to.length ||
        a.to.some(id => !Number.isInteger(id) || !state.players[id] || id === a.player)) return 'Choose a rival to ask.';
      return null;
    },
    apply(state, a, emit) {
      state.proposal = { from: a.player, give: { ...a.give }, get: { ...a.get }, to: a.to.slice(), replies: {} };
      state.proposalsMade++;
      log(state, a.player, say(state, a.player, 'offered ') + terms(a) + '.', 'trade');
      emit('offer', { player: a.player, to: a.to.slice() });
    }
  };

  actions.replyTrade = {
    validate(state, a) {
      const o = state.proposal;
      if (!o || !o.to.includes(a.player) || o.replies[a.player] !== undefined) return 'There is no offer waiting for you.';
      if (typeof a.accept !== 'boolean') return 'Answer yes or no.';
      return !a.accept || S.canAfford(state.players[a.player], o.get) ? null : 'You do not hold the cards they want.';
    },
    apply(state, a, emit) {
      const o = state.proposal;
      o.replies[a.player] = a.accept;
      state.answers[a.player] = { ...state.answers[a.player], [terms(o)]: a.accept };
      emit('reply', { player: a.player, accept: a.accept });
      if (o.to.every(id => o.replies[id] === false)) {
        log(state, null, o.to.length > 1 ? 'Nobody agreed.' : say(state, a.player, 'did not agree.'), 'trade');
      }
    }
  };

  actions.closeTrade = {
    validate(state, a) {
      const o = state.proposal;
      if (!o || o.from !== a.player) return 'You have no open offer.';
      return o.to.includes(a.with) && o.replies[a.with] ? null : 'That rival has not agreed.';
    },
    apply(state, a, emit) {
      const { give, get } = state.proposal;
      const me = state.players[a.player].hand, them = state.players[a.with].hand;
      for (const r of IT.RESOURCES) {
        const change = (get[r] || 0) - (give[r] || 0);
        me[r] += change; them[r] -= change;
      }
      state.proposal = null;
      delete state.answers[a.with];     // with other cards in hand they may think again
      earnLink(state, 'rival' + a.with, [a.player, a.with]);
      log(state, a.player, say(state, a.player, 'traded ') + listCards(give) + ' to ' + who(state, a.with) + ' for ' + listCards(get) + '.', 'trade');
      emit('trade', { player: a.player, with: a.with });
    }
  };

  actions.cancelTrade = {
    validate: (state, a) => (state.proposal && state.proposal.from === a.player ? null : 'You have no open offer.'),
    apply(state) { state.proposal = null; }
  };

  IT.Trading = { terms, answerTo, portFor, portName };
})(globalThis.IT = globalThis.IT || {});
