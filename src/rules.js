/* rules.js: the only door through which the game changes.
 *
 * Rules.perform(state, action) looks the action up, runs validate() and only then apply().
 * validate() returns null when the move is legal, or a sentence that says why it is not.
 * trading.js and cards.js add their own actions to the same table. Humans and computer
 * players use exactly the same door, and so do people in other browsers. An action can
 * therefore hold any JSON at all, so validate() checks the kind of every value it uses.
 */
(function (IT) {
  'use strict';

  const S = IT.State, { topoOf, nextRandom } = IT.Board;
  const actions = Object.create(null);   // no prototype, so that "constructor" is no action

  /* ---- Helpers shared with trading.js and cards.js -------------------------------- */

  /* Some words depend on who reads them: "You rolled 8." is "Mako rolled 8." to everyone else.
   * perSeat() puts both versions in the text, and log() picks the right one for each reader. */
  const perSeat = (ids, theirs, others) => `[${ids}|${theirs}|${others}]`;
  const readAs = (text, seat) => text.replace(/\[([\d,]+)\|(.*?)\|(.*?)\]/g,
    (all, ids, theirs, others) => (ids.split(',').includes(String(seat)) ? theirs : others));

  const say = (state, id, you, they) => perSeat(id, 'You ' + you, state.players[id].name + ' ' + (they || you));
  const who = (state, id) => perSeat(id, 'you', state.players[id].name);

  /* An entry has the words for seat 0. Online, `alt` has those for the seats that need others,
   * also where a computer plays now: a person may sit down there later and read it. */
  function log(state, player, text, kind) {
    const last = state.log[state.log.length - 1];
    const entry = { id: (last && last.id || 0) + 1, turn: state.turn, player, text: readAs(text, 0), kind: kind || 'info' };
    for (const id of state.online ? [-1, ...state.players.map(p => p.id)] : []) {      // -1 is somebody who looks on
      const words = readAs(text, id);
      if (words !== entry.text) entry.alt = { ...entry.alt, [id]: words };
    }
    state.log.push(entry);
    if (state.log.length > 200) state.log.shift();
  }

  const andList = words => words.join(', ').replace(/, ([^,]*)$/, ' and $1');   // "a, b and c"
  const cardName = r => IT.RES_INFO[r].name.toLowerCase();
  const listCards = bundle => andList(IT.RESOURCES.filter(r => bundle[r]).map(r => bundle[r] + ' ' + cardName(r)));

  function pay(state, id, cost) {
    for (const r in cost) { state.players[id].hand[r] -= cost[r]; state.supply[r] += cost[r]; }
  }
  /* The supply is finite, so a player may receive less than asked for. */
  function collect(state, id, res, n) {
    const got = Math.min(n, state.supply[res]);
    state.supply[res] -= got;
    state.players[id].hand[res] += got;
    return got;
  }

  /* A bundle is { timber: 2, ore: 1 }. Reject anything that is not whole and positive, and
   * numbers of cards that do not exist. */
  function bundleSize(bundle) {
    if (!bundle || typeof bundle !== 'object') return NaN;
    let n = 0;
    for (const r in bundle) {
      if (!IT.RESOURCES.includes(r) || !Number.isInteger(bundle[r]) || bundle[r] < 0 || bundle[r] > 400) return NaN;
      n += bundle[r];
    }
    return n;
  }

  const missingText = (p, cost) => {
    const need = IT.RESOURCES.filter(r => (cost[r] || 0) > p.hand[r]).map(r => (cost[r] - p.hand[r]) + ' more ' + cardName(r));
    return need.length ? 'You need ' + andList(need) + '.' : null;
  };

  /* Common gate for everything a player does in the main part of their own turn. */
  function mainPhase(state, a) {
    if (state.current !== a.player) return 'It is not your turn.';
    if (state.phase === 'roll') return 'Roll the dice first.';
    if (state.phase !== 'main') return 'You cannot do that right now.';
    return null;
  }

  function startRaider(state, resume) {
    state.phase = 'raider';
    state.resumePhase = resume;
  }

  /* ---- Opening placement ---------------------------------------------------------- */

  const setupGate = (state, a, need) => {
    if (state.phase !== 'setup') return 'The opening placement is over.';
    if (state.current !== a.player) return 'It is not your turn.';
    if (state.setup.need !== need) return need === 'road' ? 'Place an outpost first.' : 'Place your road first.';
    return null;
  };

  actions.setupOutpost = {
    validate(state, a) {
      return setupGate(state, a, 'outpost') || (!Number.isInteger(a.vertex) || !topoOf(state).vertices[a.vertex] ? 'That is not a corner.' : null) ||
        (S.spacingOk(state, a.vertex) ? null : 'Outposts need at least one empty corner between them.');
    },
    apply(state, a, emit) {
      state.buildings[a.vertex] = { player: a.player, type: 'outpost' };
      state.setup.vertex = a.vertex;
      state.setup.need = 'road';
      log(state, a.player, say(state, a.player, 'founded an outpost.'), 'build');
      emit('build', { player: a.player, piece: 'outpost', vertex: a.vertex });
      // The second outpost brings in one card from each tile around it.
      if (state.setup.index >= state.players.length) {
        const gains = S.emptyHand();
        for (const h of topoOf(state).vertices[a.vertex].hexes) {
          const t = state.tiles[h].terrain;
          if (t !== 'barrens') gains[t] += collect(state, a.player, t, 1);
        }
        log(state, a.player, say(state, a.player, 'start with ', 'starts with ') + (listCards(gains) || 'no cards') + '.', 'gain');
        emit('gain', { player: a.player, gains });
      }
    }
  };

  actions.setupRoad = {
    validate(state, a) {
      const gate = setupGate(state, a, 'road');
      if (gate) return gate;
      const e = Number.isInteger(a.edge) && topoOf(state).edges[a.edge];
      if (!e || state.roads[a.edge] !== undefined) return 'That path is not free.';
      return e.a === state.setup.vertex || e.b === state.setup.vertex ? null : 'This road must touch the outpost you just placed.';
    },
    apply(state, a, emit) {
      state.roads[a.edge] = a.player;
      emit('build', { player: a.player, piece: 'road', edge: a.edge });
      const s = state.setup;
      s.index++; s.need = 'outpost'; s.vertex = null;
      if (s.index < s.order.length) {
        state.current = s.order[s.index];
      } else {
        state.current = 0; state.turn = 1; state.phase = 'roll';
        log(state, null, 'Everyone is ashore. The first to ' + state.limits.goal + ' points wins.', 'turn');
      }
    }
  };

  /* ---- Dice and production -------------------------------------------------------- */

  /* Work out what every player is owed for a roll, before touching the supply. */
  function production(state, total) {
    const owed = state.players.map(S.emptyHand);
    const hexes = [], paid = [];   // paid: which building earns what, so it can be shown
    state.tiles.forEach((tile, h) => {
      if (tile.token !== total) return;
      const raided = state.raider === h;
      let any = false;
      for (const v of topoOf(state).hexes[h].vertices) {
        const b = state.buildings[v];
        if (!b || (raided && !S.isGuarded(state, b.player))) continue;
        const n = b.type === 'haven' ? 2 : 1;
        owed[b.player][tile.terrain] += n;
        paid.push({ player: b.player, vertex: v, res: tile.terrain, n });
        any = true;
      }
      if (!raided || any) hexes.push(h);
    });
    return { owed, hexes, paid };
  }

  actions.roll = {
    validate(state, a) {
      if (state.current !== a.player) return 'It is not your turn.';
      return state.phase === 'roll' ? null : 'You have already rolled this turn.';
    },
    apply(state, a, emit) {
      const die = () => 1 + Math.floor(nextRandom(state.rng) * 6);
      state.dice = [die(), die()];
      const total = state.dice[0] + state.dice[1];
      emit('roll', { player: a.player, dice: state.dice.slice() });
      log(state, a.player, say(state, a.player, 'rolled ') + total + '.', 'roll');
      if (total === 7) return raiderRoll(state, emit);

      const { owed, hexes, paid } = production(state, total);
      // If the supply cannot pay everyone owed a resource, nobody gets it. A single
      // claimant simply takes whatever is left.
      for (const r of IT.RESOURCES) {
        const want = owed.reduce((n, o) => n + o[r], 0), have = state.supply[r], name = cardName(r);
        if (want <= have) continue;
        if (owed.filter(o => o[r]).length > 1) {
          owed.forEach(o => { o[r] = 0; });
          log(state, null, 'The supply is too low on ' + name + ' to pay everyone.', 'info');
        } else log(state, null, 'The supply has ' + (have ? 'only ' + have : 'no') + ' ' + name + ' left.', 'info');
      }
      // Say what each building really brings in: a lone claimant may get less than it is owed.
      const left = { ...state.supply };
      for (const x of paid) {
        x.n = Math.min(x.n, owed[x.player][x.res], left[x.res]);
        left[x.res] -= x.n;
      }
      emit('produce', { hexes, paid: paid.filter(x => x.n) });
      let any = false;
      owed.forEach((o, id) => {
        for (const r of IT.RESOURCES) o[r] = collect(state, id, r, o[r]);
        const text = listCards(o);
        if (!text) return;
        any = true;
        log(state, id, say(state, id, 'received ') + text + '.', 'gain');
        emit('gain', { player: id, gains: o });
      });
      if (!any) log(state, null, 'No one collected anything.', 'info');
      state.phase = 'main';
    }
  };

  function raiderRoll(state, emit) {
    log(state, null, 'The raider is on the move.', 'raider');
    emit('raiderRoll', {});
    state.discards = {};
    for (const p of state.players) {
      const n = S.handSize(p);
      if (n > IT.HAND_LIMIT && !S.isGuarded(state, p.id)) state.discards[p.id] = Math.floor(n / 2);
    }
    if (Object.keys(state.discards).length) { state.phase = 'discard'; state.resumePhase = 'main'; }
    else startRaider(state, 'main');
  }

  actions.discard = {
    validate(state, a) {
      const due = state.discards[a.player];
      if (state.phase !== 'discard' || !due) return 'You have nothing to hand in.';
      if (bundleSize(a.cards) !== due) return 'Choose exactly ' + due + ' cards.';
      return S.canAfford(state.players[a.player], a.cards) ? null : 'You do not hold those cards.';
    },
    apply(state, a, emit) {
      pay(state, a.player, a.cards);
      delete state.discards[a.player];
      log(state, a.player, say(state, a.player, 'lost ') + bundleSize(a.cards) + ' cards to the raid.', 'raider');
      emit('discard', { player: a.player });
      if (!Object.keys(state.discards).length) startRaider(state, 'main');
    }
  };

  /* ---- The raider ------------------------------------------------------------------ */

  function endRaider(state) {
    state.phase = state.resumePhase || 'main';
    state.resumePhase = null;
    state.stealFrom = [];
  }

  function rob(state, thief, victim, emit) {
    const hand = state.players[victim].hand;
    const pool = IT.RESOURCES.flatMap(r => Array(hand[r]).fill(r));
    const res = pool[Math.floor(nextRandom(state.rng) * pool.length)];
    hand[res]--;
    state.players[thief].hand[res]++;
    // Only these two know which card it was.
    log(state, thief, say(state, thief, 'took ') + perSeat([thief, victim], '1 ' + cardName(res), 'a card') + ' from ' + who(state, victim) + '.', 'raider');
    emit('steal', { player: thief, victim, res });
  }

  actions.moveRaider = {
    validate(state, a) {
      if (state.phase !== 'raider' || state.current !== a.player) return 'You cannot move the raider now.';
      if (!Number.isInteger(a.hex) || !topoOf(state).hexes[a.hex]) return 'That is not a tile.';
      return a.hex === state.raider ? 'The raider must move to a different tile.' : null;
    },
    apply(state, a, emit) {
      state.raider = a.hex;
      const t = state.tiles[a.hex];
      log(state, a.player, say(state, a.player, 'sent the raider to ') +
        (t.terrain === 'barrens' ? 'the Barrens.' : 'a ' + IT.TERRAIN_NAMES[t.terrain].toLowerCase() + ' (' + t.token + ').'), 'raider');
      emit('raider', { player: a.player, hex: a.hex });
      const targets = S.victims(state, a.hex, a.player);
      if (targets.length > 1) { state.phase = 'steal'; state.stealFrom = targets; return; }
      if (targets.length === 1) rob(state, a.player, targets[0], emit);
      endRaider(state);
    }
  };

  actions.steal = {
    validate(state, a) {
      if (state.phase !== 'steal' || state.current !== a.player) return 'There is no one to take a card from.';
      return state.stealFrom.includes(a.target) ? null : 'That rival is not beside the raider.';
    },
    apply(state, a, emit) {
      rob(state, a.player, a.target, emit);
      endRaider(state);
    }
  };

  /* ---- Building --------------------------------------------------------------------- */

  /* Everything about a build except where it goes. The UI uses it to disable buttons. */
  function buildBlocker(state, id, piece) {
    const gate = mainPhase(state, { player: id });
    if (gate) return gate;
    if (piece === 'card') {
      if (!state.deck.length) return 'The card deck is empty.';
    } else {
      if (S.piecesLeft(state, id)[piece] < 1) return 'You have no ' + piece + ' pieces left.';
    }
    if (!(piece === 'road' && state.freeRoads > 0)) {
      const short = missingText(state.players[id], IT.COSTS[piece]);
      if (short) return short;
    }
    if (piece === 'road' && !S.roadSpots(state, id).length) return 'There is no free path next to your network.';
    if (piece === 'outpost' && !S.outpostSpots(state, id).length) return 'None of your roads reach an open corner. Extend a road first.';
    if (piece === 'haven' && !S.havenSpots(state, id).length) return 'You have no outpost to upgrade.';
    return null;
  }

  actions.buildRoad = {
    validate(state, a) {
      return buildBlocker(state, a.player, 'road') ||
        (S.roadSpots(state, a.player).includes(a.edge) ? null : 'A road must join your own road, outpost or haven.');
    },
    apply(state, a, emit) {
      const free = state.freeRoads > 0;
      if (free) state.freeRoads--; else pay(state, a.player, IT.COSTS.road);
      state.roads[a.edge] = a.player;
      if (state.freeRoads && (!S.piecesLeft(state, a.player).road || !S.roadSpots(state, a.player).length)) state.freeRoads = 0;
      log(state, a.player, say(state, a.player, 'built a road') + (free ? ' for free.' : '.'), 'build');
      emit('build', { player: a.player, piece: 'road', edge: a.edge });
    }
  };

  actions.buildOutpost = {
    validate(state, a) {
      return buildBlocker(state, a.player, 'outpost') ||
        (S.outpostSpots(state, a.player).includes(a.vertex) ? null :
          'An outpost must sit on your road with no building on a neighbouring corner.');
    },
    apply(state, a, emit) {
      pay(state, a.player, IT.COSTS.outpost);
      state.buildings[a.vertex] = { player: a.player, type: 'outpost' };
      log(state, a.player, say(state, a.player, 'built an outpost.'), 'build');
      emit('build', { player: a.player, piece: 'outpost', vertex: a.vertex });
    }
  };

  actions.buildHaven = {
    validate(state, a) {
      return buildBlocker(state, a.player, 'haven') ||
        (S.havenSpots(state, a.player).includes(a.vertex) ? null : 'A haven replaces one of your own outposts.');
    },
    apply(state, a, emit) {
      pay(state, a.player, IT.COSTS.haven);
      state.buildings[a.vertex].type = 'haven';
      log(state, a.player, say(state, a.player, 'upgraded an outpost to a haven.'), 'build');
      emit('build', { player: a.player, piece: 'haven', vertex: a.vertex });
    }
  };

  actions.endTurn = {
    validate: mainPhase,
    apply(state, a, emit) {
      state.current = (state.current + 1) % state.players.length;
      state.turn++;
      state.phase = 'roll';
      state.freeRoads = 0;
      state.marketDay = false;
      state.cardPlayed = false;
      state.proposalsMade = 0;
      state.answers = {};
      state.tradedThisTurn = {};
      emit('turn', { player: state.current });
      if (state.current === 0 && state.wrecks.length) {      // a new round
        state.wrecks = IT.Ports.tide(state.wrecks, state.rng);
        log(state, null, 'The tide brings new offers to the shipwrecks.', 'trade');
      }
    }
  };

  /* ---- Awards and victory ------------------------------------------------------------ */

  function updateAwards(state) {
    // Longest road: the holder keeps it on a tie. If a rival's building cuts the holder
    // below the best and several rivals tie for first, nobody holds it.
    const lengths = state.players.map(p => S.roadLength(state, p.id));
    const best = Math.max(...lengths), held = state.longestRoad.player;
    let owner = null;
    if (best >= IT.LONGEST_ROAD_MIN) {
      const leaders = lengths.flatMap((n, i) => (n === best ? [i] : []));
      owner = leaders.includes(held) ? held : leaders.length === 1 ? leaders[0] : null;
    }
    if (owner !== held) {
      log(state, owner, owner === null ? 'No one holds the longest road now.' :
        say(state, owner, 'now hold the longest road (+2 points).', 'now holds the longest road (+2 points).'), 'award');
    }
    state.longestRoad = { player: owner, length: owner === null ? 0 : best };

    // Trading network: links are never lost, so it only moves when a rival pulls ahead. One
    // trade can lift two players at once, so bring the holder up to date before comparing.
    const keeper = state.network.player;
    if (keeper !== null) state.network.links = state.players[keeper].links;
    // If one trade takes two players to the award together, the one whose turn it is gets it.
    const n = state.players.length;
    for (let i = 0; i < n; i++) {
      const p = state.players[(state.current + i) % n];
      if (p.links >= IT.NETWORK_MIN && p.links > state.network.links) {
        if (state.network.player !== p.id) {
          log(state, p.id, say(state, p.id, 'now run the largest trading network (+2 points).', 'now runs the largest trading network (+2 points).'), 'award');
        }
        state.network = { player: p.id, links: p.links };
      }
    }
  }

  /* You can only win on your own turn, once your total (secret cards included) is enough. */
  function checkVictory(state, emit) {
    if (state.phase === 'setup' || S.score(state, state.current).total < state.limits.goal) return;
    state.winner = state.current;
    state.phase = 'over';
    state.proposal = null;
    log(state, state.winner, say(state, state.winner, 'won the game!'), 'award');
    emit('win', { player: state.winner });
  }

  /* Running totals for the result screen, read off the events of each move. */
  function keepStats(state, events) {
    const stats = id => state.players[id].stats;
    for (const e of events) {
      if (e.type === 'gain') stats(e.player).collected += bundleSize(e.gains);
      if (e.type === 'trade') {
        stats(e.player).trades++;
        if (e.with !== undefined) stats(e.with).trades++;
      }
      if (e.type === 'steal') stats(e.victim).robbed++;
    }
  }

  /* ---- The door ----------------------------------------------------------------------- */

  const proposalActions = ['replyTrade', 'closeTrade', 'cancelTrade'];

  function validate(state, action) {
    if (state.phase === 'over') return 'The game is over.';
    const rule = action && typeof action.type === 'string' && actions[action.type];
    if (!rule) return 'Unknown action.';
    if (!Number.isInteger(action.player) || !state.players[action.player]) return 'Unknown player.';
    if (state.proposal && !proposalActions.includes(action.type)) return 'Settle the open trade offer first.';
    return rule.validate(state, action);
  }

  function perform(state, action) {
    const error = validate(state, action);
    if (error) return { ok: false, error, events: [] };
    const events = [];
    const emit = (type, data) => events.push({ type, ...data });
    state.answers = state.answers || {};     // games saved by older versions have none
    actions[action.type].apply(state, action, emit);
    keepStats(state, events);
    updateAwards(state);
    checkVictory(state, emit);
    IT.Stats.note(state, events);
    return { ok: true, error: null, events };
  }

  IT.Rules = {
    actions, perform, validate, buildBlocker, production,
    help: { say, who, log, cardName, listCards, pay, collect, bundleSize, missingText, mainPhase, startRaider }
  };
})(globalThis.IT = globalThis.IT || {});
