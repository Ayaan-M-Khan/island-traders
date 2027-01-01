/* cards.js: buying and playing development cards.
 *
 * Limits: one card played per turn, and never on the turn it was bought.
 * Each entry in `effects` has an optional check() and a run().
 */
(function (IT) {
  'use strict';

  const S = IT.State, { actions, buildBlocker, help } = IT.Rules;
  const { say, log, listCards, pay, collect, startRaider } = help;

  const effects = {
    scout: {
      run(state) { startRaider(state, state.phase); }
    },
    builder: {
      check(state, a) {
        if (!S.piecesLeft(state, a.player).road) return 'You have no road pieces left.';
        return S.roadSpots(state, a.player).length ? null : 'There is no free path next to your network.';
      },
      run(state, a) { state.freeRoads = Math.min(2, S.piecesLeft(state, a.player).road); }
    },
    surge: {
      // action.take is a list of two resource names
      check(state, a) {
        if (!a.take) return null; // the UI asks for the choice before it performs the action
        if (!Array.isArray(a.take) || a.take.length !== 2 || a.take.some(r => !IT.RESOURCES.includes(r))) return 'Choose two resources.';
        const short = a.take.find(r => state.supply[r] < a.take.filter(x => x === r).length);
        return short ? 'The supply is out of ' + IT.RES_INFO[short].name.toLowerCase() + '.' : null;
      },
      run(state, a, emit) {
        const gains = S.emptyHand();
        for (const r of a.take) gains[r] += collect(state, a.player, r, 1);
        log(state, a.player, say(state, a.player, 'took ') + listCards(gains) + ' from the supply.', 'gain');
        emit('gain', { player: a.player, gains });
      }
    },
    guard: {
      run(state, a) { state.players[a.player].guardUntil = state.turn + IT.GUARD_ROUNDS * state.players.length; }
    },
    marketday: {
      run(state) { state.marketDay = true; }
    }
  };

  /* Why can't this card be played now? null means it can. */
  function playBlocker(state, a) {
    const info = Object.keys(IT.CARDS).includes(a.card) && IT.CARDS[a.card];
    if (!info) return 'Unknown card.';
    if (!effects[a.card]) return 'Keep this card. Its point already counts.';
    if (state.current !== a.player) return 'It is not your turn.';
    const held = state.players[a.player].cards.filter(c => c.type === a.card);
    if (!held.length) return 'You do not hold that card.';
    if (!info.phases.includes(state.phase)) return state.phase === 'roll' ? 'Roll the dice first.' : 'You cannot play a card right now.';
    if (state.cardPlayed) return 'You can play one card per turn.';
    if (!held.some(c => c.turn < state.turn)) return 'You can play this card from your next turn.';
    const check = effects[a.card].check;
    return check ? check(state, a) : null;
  }

  actions.buyCard = {
    validate: (state, a) => buildBlocker(state, a.player, 'card'),
    apply(state, a, emit) {
      pay(state, a.player, IT.COSTS.card);
      const type = state.deck.pop();
      state.players[a.player].cards.push({ type, turn: state.turn });
      log(state, a.player, say(state, a.player, 'bought a development card.'), 'card');
      emit('buyCard', { player: a.player, card: type });
    }
  };

  actions.playCard = {
    validate(state, a) {
      return playBlocker(state, a) || (a.card === 'surge' && !a.take ? 'Choose two resources.' : null);
    },
    apply(state, a, emit) {
      const p = state.players[a.player];
      p.cards.splice(p.cards.findIndex(c => c.type === a.card && c.turn < state.turn), 1);
      p.played.push(a.card);
      state.cardPlayed = true;
      log(state, a.player, say(state, a.player, 'played ') + IT.CARDS[a.card].name + '.', 'card');
      emit('playCard', { player: a.player, card: a.card });
      effects[a.card].run(state, a, emit);
    }
  };

  IT.Cards = { playBlocker };
})(globalThis.IT = globalThis.IT || {});
