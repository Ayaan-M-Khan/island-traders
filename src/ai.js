/* ai.js: the computer players.
 *
 * AI.next(state, player) answers one question: what should this player do right now? It only
 * reads the state and returns a single action, which goes through Rules.perform like any
 * human move. The game loop calls it again after every action until the turn has passed on.
 *
 * How it thinks: everything is measured in dice rolls. rollsUntil() says how long a purchase
 * takes at the current income, and every option is scored by how many rolls it leaves until
 * the goal of this game. The quickest option is the plan. Trades, cards and discards are then judged by
 * one test: do they bring victory closer?
 *
 * Fair play: it never reads a rival's hand or cards, or the deck. It knows what anyone at the
 * table can see: the board, hand sizes, trade links and visible points. The one exception is
 * a courtesy. People are never asked for cards they do not hold (see partners).
 *
 * It plays from whatever the state says, without any memory of its own plans. So it can take
 * over a seat in the middle of anything when a person leaves an online game.
 */
(function (IT) {
  'use strict';

  const S = IT.State, { topoOf, pips } = IT.Board, RES = IT.RESOURCES;
  const NOTHING = Object.freeze(S.emptyHand());
  const NEVER = 9999; // rolls, so it means "not in this game"

  /* What separates the three levels. Each player in the state has one of their own. */
  const LEVELS = {
    easy: {
      noise: 0.7,      // how far off a judgement can be: 0.7 means up to 35% either way
      idle: 0.3,       // chance to stop early instead of looking for the next move
      cards: 0.35,     // chance to notice that a card could be played
      offers: 1,       // most trade offers in one turn
      offerOdds: 0.12, // chance to think of making one
      hope: 0.75,      // how likely a yes must look before asking
      margin: 1,       // what a trade must gain, in average cards
      shun: 1.1,       // no trades with a rival who shows this share of the goal
      grudge: 0,       // how strongly the raider prefers the leader
      roads: 1,        // how many roads ahead it looks for the longest road
      reach: 3,        // and for a place to build
      ahead: 0,        // how many things that could follow it weighs for every purchase
      schemes: false   // races rivals for spots, roads and the trading network
    },
    normal: {
      noise: 0.35, idle: 0, cards: 1, offers: 2, offerOdds: 1, hope: 0.75, margin: 0.6,
      shun: 0.9, grudge: 1, roads: 2, reach: 3, ahead: 0, schemes: false
    },
    hard: {
      noise: 0, idle: 0, cards: 1, offers: 3, offerOdds: 1, hope: 0.65, margin: 0.4,
      shun: 0.8, grudge: 1.2, roads: 5, reach: 4, ahead: 8, schemes: true
    }
  };

  /* ---- Small tools ---------------------------------------------------------------------- */

  const size = bundle => RES.reduce((n, r) => n + (bundle[r] || 0), 0);

  /* A copy of a hand after paying one bundle and receiving another. */
  function swap(hand, pay, take) {
    const h = {};
    for (const r of RES) h[r] = hand[r] - (pay[r] || 0) + (take[r] || 0);
    return h;
  }

  /* The price of several pieces together: priceOf({ road: 2, outpost: 1 }). */
  function priceOf(pieces) {
    const sum = S.emptyHand();
    for (const p in pieces) for (const r in IT.COSTS[p]) sum[r] += pieces[p] * IT.COSTS[p][r];
    return sum;
  }

  /* The item with the highest score. A grain of chance settles ties, so that nobody is
   * singled out just for having the first seat. */
  function best(list, score) {
    let top, high = -Infinity;
    for (const item of list) {
      const s = score(item) + AI.random() * 1e-6;
      if (s > high) { high = s; top = item; }
    }
    return top;
  }

  /* A judgement that is off by a little or a lot, depending on the level. */
  const blur = view => 1 + view.level.noise * (AI.random() - 0.5);

  /* ---- Income and time ------------------------------------------------------------------ */

  /* How strong an income is, in average cards per roll. These numbers were not guessed: they
   * come from comparing the openings of 2400 simulated games with who won. Plain output counts
   * most, and every extra kind of resource is worth about one more dot on a token. */
  const WEIGHT = { timber: 1.15, grain: 0.9, clay: 1.1, ore: 1.1, sheep: 1 };
  const VARIETY = 1.2 / 36;
  /* A port alone helps less than one might think: over 3300 such games, whoever had one did no better than others
   * with the same numbers, and bots that went far out of their way for one lost. So it tips the
   * scales between places that are about equally good. */
  const PORTS = 0.12;
  const strength = income => RES.reduce((n, r) => n + WEIGHT[r] * income[r] + (income[r] > 0 ? VARIETY : 0), 0);

  const BASKET = priceOf({ road: 4, outpost: 3, haven: 2, card: 2 }); // a long shopping list
  const CARDS_PER_POINT = 5; // what a victory point costs, roads and detours included
  const CARD_WORTH = 0.65;   // points that a development card is worth on average if it is no Hidden Cache

  /* Add the cards per roll that a building on corner v brings. A raided tile counts
   * half, because the raider never stays for long. */
  function addYield(state, v, times, income) {
    for (const h of topoOf(state).vertices[v].hexes) {
      const { terrain, token } = state.tiles[h];
      if (token) income[terrain] += times * pips(token) / 36 * (h === state.raider ? 0.5 : 1);
    }
    return income;
  }

  function incomeOf(state, id) {
    const income = S.emptyHand();
    for (const v in state.buildings) {
      const b = state.buildings[v];
      if (b.player === id) addYield(state, v, b.type === 'haven' ? 2 : 1, income);
    }
    return income;
  }

  /* Rolls until hand plus income covers a price, when rates[r] spare cards of r swap for 1. The
   * shortfall shrinks in straight pieces, so a few Newton steps land on the exact answer. */
  function rollsUntil(price, hand, income, rates) {
    let t = 0;
    for (let i = 0; i < 8; i++) {
      let short = 0, speed = 0;
      for (const r of RES) {
        const gap = (price[r] || 0) - hand[r] - income[r] * t;
        const worth = gap > 0 ? 1 : 1 / rates[r];
        short += gap * worth;
        speed += income[r] * worth;
      }
      if (short < 1e-9) return t;
      if (!speed || t > NEVER) return NEVER;
      t += short / speed;
    }
    return t;
  }

  /* ---- Ports ------------------------------------------------------------------------------ */

  /* What the market wants of each resource, apart from a Market Day, which is over tomorrow. */
  function ratesOf(state, id) {
    const plain = { ...state, marketDay: false };
    return Object.fromEntries(RES.map(r => [r, S.marketRate(plain, id, r)]));
  }

  /* What kinds of port each corner gives access to. */
  function harbors(state) {
    const at = {};
    for (const { edge, kind } of state.ports) {
      const { a, b } = topoOf(state).edges[edge];
      for (const v of [a, b]) (at[v] = at[v] || []).push(kind);
    }
    return at;
  }

  /* The rates after building on corner v. The same object if nothing gets better there. */
  function ratesWith(view, v, rates) {
    for (const kind of view.harbors[v] || []) {
      for (const r of RES) {
        const rate = kind === 'any' ? IT.PORT_RATE.any : kind === r ? IT.PORT_RATE.own : rates[r];
        if (rate < rates[r]) rates = { ...rates, [r]: rate };
      }
    }
    return rates;
  }

  /* How strong an income is together with the ports that it can use: as much stronger as they
   * shorten the way to a long shopping list. So a 2:1 port counts when its resource is plentiful. */
  function power(view, income, rates) {
    const plain = strength(income);
    if (rates === view.noPorts || !plain) return plain;
    const quicker = rollsUntil(BASKET, NOTHING, income, view.noPorts) / rollsUntil(BASKET, NOTHING, income, rates);
    return plain * (1 + PORTS * (quicker - 1));
  }

  /* ---- Reading the board ---------------------------------------------------------------- */

  const otherEnd = (edge, v) => (edge.a === v ? edge.b : edge.a);

  /* The corners from which each player can go on building. */
  function homes(state) {
    const at = state.players.map(() => new Set());
    for (const v in state.buildings) at[state.buildings[v].player].add(Number(v));
    for (const e in state.roads) {
      const id = state.roads[e], { a, b } = topoOf(state).edges[e];
      for (const v of [a, b]) if (!state.buildings[v]) at[id].add(v);
    }
    return at;
  }

  /* Roads a player still needs to reach each corner, and the first path on the way. */
  function reach(view, id, limit) {
    const { state } = view, roads = {}, first = {};
    let front = [...view.homes[id]];
    for (const v of front) roads[v] = 0;
    for (let d = 1; d <= limit; d++) {
      const next = [];
      for (const v of front) {
        if (d > 1 && state.buildings[v]) continue; // a rival's building blocks the way
        for (const e of topoOf(state).vertices[v].edges) {
          const w = otherEnd(topoOf(state).edges[e], v);
          if (state.roads[e] !== undefined || roads[w] !== undefined) continue;
          roads[w] = d;
          first[w] = d > 1 ? first[v] : e;
          next.push(w);
        }
      }
      front = next;
    }
    return { roads, first };
  }

  /* The quickest way to win the longest road, or to stay clear of a rival who is close. Roads
   * are added one by one where they lengthen the route most. Null if it takes too many. */
  function searchRoads(state, id, limit) {
    const lengths = state.players.map(p => S.roadLength(state, p.id));
    const mine = lengths[id], rival = Math.max(...lengths.filter((n, p) => p !== id));
    const holding = state.longestRoad.player === id;
    if (holding && rival < mine - 1) return null;
    const target = holding ? mine + 1 : Math.max(IT.LONGEST_ROAD_MIN, rival + 1);
    let roads = state.roads, first;
    for (let n = 1; n <= limit && mine + limit >= target; n++) {
      let longest = 0, pick;
      for (const e of S.roadSpots({ ...state, roads }, id)) {
        const length = S.roadLength({ ...state, roads: { ...roads, [e]: id } }, id);
        if (length > longest) { longest = length; pick = e; }
      }
      if (pick === undefined) return null;
      if (first === undefined) first = pick;
      if (longest >= target) return { roads: n, first, holding };
      roads = { ...roads, [pick]: id };
    }
    return null;
  }

  /* That search is by far the slowest thing here, so each player's last answer is kept for as
   * long as the map stays the same. */
  const raceMemo = {};
  function roadRace(state, id, limit) {
    const key = JSON.stringify([limit, state.longestRoad.player, state.roads, state.buildings]);
    if (!raceMemo[id] || raceMemo[id].key !== key) raceMemo[id] = { key, answer: searchRoads(state, id, limit) };
    return raceMemo[id].answer;
  }

  /* Rolls a rival seems to need to win, judging only by what lies on the table. */
  function outlook(view, rival) {
    const { state } = view;
    if (!view.outlook[rival]) {
      view.outlook[rival] = Math.max(1, state.limits.goal - S.score(state, rival).visible) / Math.max(0.05, strength(incomeOf(state, rival)));
    }
    return view.outlook[rival];
  }

  /* How much a rival matters to the raider and in trades: 1 for the one most likely to win
   * next, less for the others. */
  function threat(view, rival) {
    const rivals = view.state.players.filter(p => p.id !== view.id);
    return (Math.min(...rivals.map(p => outlook(view, p.id))) / outlook(view, rival)) ** view.level.grudge;
  }

  /* ---- Making a plan -------------------------------------------------------------------- */

  /* Everything one decision needs to know, worked out once. When it places a person's opening
   * for them (the quick start), it always does so with the best judgement. */
  function look(state, id, level) {
    const me = state.players[id], players = state.players.length;
    const helping = me.human && state.phase === 'setup';
    const view = {
      state, id, me, players,
      level: level || (helping ? LEVELS.hard : LEVELS[me.level] || LEVELS.normal),
      income: incomeOf(state, id),
      rates: ratesOf(state, id),
      harbors: harbors(state), homes: homes(state),
      need: Math.max(1, state.limits.goal - S.score(state, id).total),
      soon: (id - state.current + players) % players, // rolls before it is my turn to buy
      outlook: [], tastes: [] // guesses about rivals, filled in when needed
    };
    const plain = me.links >= IT.LINKS_FOR_RATE ? IT.MARKET_RATE_LINKED : IT.MARKET_RATE;
    view.noPorts = Object.fromEntries(RES.map(r => [r, plain]));
    if (RES.every(r => view.rates[r] === plain)) view.rates = view.noPorts;
    view.power = power(view, view.income, view.rates);
    view.perCard = 1 / Math.max(0.05, view.power); // rolls it takes to collect an average card
    view.perPoint = CARDS_PER_POINT * view.perCard;           // rolls that one more point takes
    view.idle = view.need * view.perPoint;                    // rolls to victory from where I stand
    return view;
  }

  /* How strong would this income be with one more outpost on v? */
  const settled = (view, v, income, rates) => power(view, addYield(view.state, v, 1, { ...income }), ratesWith(view, v, rates));

  const PIECES = { road: 'buildRoad', outpost: 'buildOutpost', haven: 'buildHaven', card: 'buyCard' };

  /* Rolls that this many more points take with an income of this power. */
  const toGo = (points, strong) => Math.max(0, points) * CARDS_PER_POINT / Math.max(0.05, strong);

  /* List what there is to save for. Every option has the full `price`, the `piece` to buy
   * first with its `action`, and `rest`: the rolls left after it at the income it brings. */
  function listOptions(view) {
    const { state, id, level, income, rates, need } = view;
    const left = S.piecesLeft(state, id), free = state.freeRoads, list = [];

    /* `chance` is how likely it is to work out at all, and `corner` where a new building stands. */
    function add(piece, place, pieces, points, chance, corner) {
      const then = { income, rates };
      if (corner !== undefined) {
        then.income = addYield(state, corner, 1, { ...income });
        then.rates = ratesWith(view, corner, rates);
      }
      const rest = chance * toGo(need - points, power(view, then.income, then.rates)) + (1 - chance) * view.idle;
      list.push({ piece, price: priceOf(pieces), action: { type: PIECES[piece], player: id, ...place }, rest, points, chance, corner, built: pieces, ...then });
    }

    if (left.haven) for (const v of S.havenSpots(state, id)) add('haven', { vertex: v }, { haven: 1 }, 1, 1, v);
    if (left.outpost) {
      const mine = reach(view, id, Math.min(level.reach, left.road));
      const rivals = level.schemes ? state.players.filter(p => p.id !== id).map(p => reach(view, p.id, level.reach).roads) : [];
      for (const v in mine.roads) {
        if (!S.spacingOk(state, v)) continue;
        const d = mine.roads[v];
        // The further away a spot is, and the closer a rival, the likelier it is gone in time.
        const race = Math.min(...rivals.map(r => r[v] ?? NEVER), NEVER) - d;
        const chance = d === 0 ? 1 : (1 - 0.08 * d) * (race <= 0 ? 0.6 : race === 1 ? 0.85 : 1);
        add(d ? 'road' : 'outpost', d ? { edge: mine.first[v] } : { vertex: Number(v) },
          { road: Math.max(0, d - free), outpost: 1 }, 1, chance, Number(v));
      }
    }
    const race = left.road ? roadRace(state, id, Math.min(level.roads, left.road)) : null;
    if (race && (!race.holding || level.schemes)) {
      add('road', { edge: race.first }, { road: Math.max(0, race.roads - free) }, race.holding ? 0.6 : 2, 1);
    }
    if (state.deck.length) {
      // What the deck was made of is no secret. For a far goal it has many more Hidden Caches.
      const { deck } = state.limits, caches = deck.cache / Object.values(deck).reduce((a, b) => a + b);
      add('card', {}, { card: 1 }, caches + (1 - caches) * CARD_WORTH, 1);
    }
    if (level.ahead) lookAhead(view, list);
    for (const o of list) o.rest *= blur(view);
    return list;
  }

  /* Judge every option by the best one that can follow it, instead of by an average point. */
  function lookAhead(view, list) {
    const { state, need, rates, income } = view, { vertices } = topoOf(state);
    const fast = list.map(o => ({ o, t: rollsUntil(o.price, NOTHING, income, rates) + o.rest }))
      .sort((a, b) => a.t - b.t).slice(0, view.level.ahead).map(x => x.o);
    const haven = { price: IT.COSTS.haven, points: 1, chance: 1, built: { haven: 1 } };
    view.idle = Math.min(...fast.map(o => rollsUntil(o.price, NOTHING, income, rates) + o.rest), view.idle);
    const rests = list.map(o => {
      if (o.points >= need) return o.rest;
      const alone = toGo(need - o.points, power(view, o.income, o.rates));
      let top = NEVER;
      for (const next of o.built.outpost ? [...fast, { ...haven, corner: o.corner }] : fast) {
        if (next === o && o.piece !== 'card') continue;
        if (next.built.outpost && o.built.outpost && vertices[o.corner].adj.includes(next.corner)) continue;
        const grown = next.corner === undefined ? o.income : addYield(state, next.corner, 1, { ...o.income });
        const swaps = next.corner === undefined ? o.rates : ratesWith(view, next.corner, o.rates);
        const after = next.chance * toGo(need - o.points - next.points, power(view, grown, swaps)) + (1 - next.chance) * alone;
        top = Math.min(top, rollsUntil(next.price, NOTHING, o.income, o.rates) + after);
      }
      return o.chance * top + (1 - o.chance) * view.idle;
    });
    list.forEach((o, i) => { o.rest = Math.min(NEVER, rests[i]); });
  }

  /* Rolls to victory with this option and this hand. What cannot be paid for now has to wait
   * for the next turn at least. */
  function time(view, option, hand) {
    if (S.canAfford({ hand }, option.price)) return view.soon + option.rest;
    return Math.max(view.soon || view.players, rollsUntil(option.price, hand, view.income, view.rates)) + option.rest;
  }

  /* What a hand is good for, in rolls. Mostly the quickest option, and partly a long shopping
   * list, so that a scarce card keeps its value when the plan does not need it yet. */
  const FORESIGHT = 0.4;
  const outcome = (view, hand) => view.options.reduce((t, o) => Math.min(t, time(view, o, hand)), NEVER) +
    FORESIGHT * rollsUntil(BASKET, hand, view.income, view.rates);

  /* ---- Opening placement ---------------------------------------------------------------- */

  /* Intersections exactly two paths away: the nearest places for a next outpost. */
  const nextDoor = ({ vertices }, v) => [...new Set(vertices[v].adj.flatMap(a => vertices[a].adj))].filter(w => w !== v);

  /* Take the richest spot, and keep an eye on where the next outpost could go. The second
   * outpost also pays out a card per tile, a small bonus. */
  function openOutpost(view) {
    const { state, id, income } = view;
    const spots = S.outpostSpots(state, id), open = new Set(spots);
    const vertex = best(spots, v => {
      const grown = addYield(state, v, 1, { ...income }), rates = ratesWith(view, v, view.rates);
      const room = Math.max(0, ...nextDoor(topoOf(state), v).filter(w => open.has(w)).map(w => settled(view, w, grown, rates)));
      return (power(view, grown, rates) + 0.25 * room) * blur(view);
    });
    return { type: 'setupOutpost', player: id, vertex };
  }

  /* Point the first road at the best place for a third outpost. */
  function openRoad(view) {
    const { state, id, income } = view, from = state.setup.vertex;
    const value = v => (S.spacingOk(state, v) ? settled(view, v, income, view.rates) : 0);
    const edge = best(topoOf(state).vertices[from].edges.filter(e => state.roads[e] === undefined), e => {
      let top = 0;
      for (const v of topoOf(state).vertices[otherEnd(topoOf(state).edges[e], from)].adj) {
        if (v === from || state.buildings[v]) continue;
        top = Math.max(top, value(v), ...topoOf(state).vertices[v].adj.map(w => 0.9 * value(w)));
      }
      return top;
    });
    return { type: 'setupRoad', player: id, edge };
  }

  /* ---- The raider ----------------------------------------------------------------------- */

  /* Hurt rivals, leaders most of all, never yourself, and preferably rob someone. */
  function sendRaider(view) {
    const { state, id, level } = view;
    const hex = best(topoOf(state).hexes.filter(h => h.id !== state.raider), h => {
      let harm = S.victims(state, h.id, id).length ? 2 : 0;
      for (const v of h.vertices) {
        const b = state.buildings[v];
        if (!b) continue;
        const loss = pips(state.tiles[h.id].token) * (b.type === 'haven' ? 2 : 1);
        if (b.player === id) harm -= 3 * loss;
        else if (!S.isGuarded(state, b.player)) harm += loss * threat(view, b.player);
      }
      return harm + level.noise * 12 * AI.random();
    });
    return { type: 'moveRaider', player: id, hex: hex.id };
  }

  function steal(view) {
    const { state, id } = view;
    const target = best(state.stealFrom, p => threat(view, p) + 0.05 * S.handSize(state.players[p]));
    return { type: 'steal', player: id, target };
  }

  /* Hand in what the plan can spare. Ties go to the resource that comes back soonest. */
  function discard(view) {
    const { state, id, me, level } = view;
    const plan = choose(view), cards = S.emptyHand();
    for (let due = state.discards[id]; due > 0; due--) {
      const r = best(RES.filter(x => me.hand[x] > cards[x]),
        x => me.hand[x] - cards[x] - (plan.price[x] || 0) + view.income[x] + level.noise * 4 * AI.random());
      cards[r]++;
    }
    return { type: 'discard', player: id, cards };
  }

  /* ---- Spending ------------------------------------------------------------------------- */

  /* Very late in a game there may be nothing left to buy. Every card is then a spare one. */
  const NO_PLAN = { piece: null, price: NOTHING, action: null, rest: NEVER };
  const choose = view => best(view.options, o => -time(view, o, view.me.hand)) || NO_PLAN;

  /* Cards above the hand limit are likely to be lost: the expected cost of ending a turn with
   * n cards in hand, in rolls. The more rivals, the more likely somebody rolls a 7 before my next turn. */
  function risk(view, n) {
    if (n <= IT.HAND_LIMIT || S.isGuarded(view.state, view.id)) return 0;
    return (1 - (5 / 6) ** view.players) * Math.floor(n / 2) * view.perCard;
  }

  /* Buy the best thing the hand can pay for. A purchase outside the plan, or a first road
   * towards a distant spot, must be worth more than the delay it causes. */
  function buy(view, plan) {
    const { me } = view, n = S.handSize(me), now = time(view, plan, me.hand);
    const gain = o => {
      const price = IT.COSTS[o.piece];
      if (!S.canAfford(me, price)) return -Infinity;
      const saved = (view.idle - o.rest) * size(price) / size(o.price);
      const delay = o === plan ? 0 : time(view, plan, swap(me.hand, price, NOTHING)) - now;
      return saved - delay + risk(view, n) - risk(view, n - size(price));
    };
    const pick = best(view.options, gain);
    return pick && gain(pick) > 0 ? pick.action : null;
  }

  /* Can market trades at these rates finish the purchase right now? */
  function marketCovers(view, price, rates) {
    const { hand } = view.me, { supply } = view.state;
    let short = 0, swaps = 0;
    for (const r of RES) {
      const spare = hand[r] - (price[r] || 0);
      if (spare >= 0) swaps += Math.floor(spare / rates[r]);
      else if (supply[r] < -spare) return false;
      else short -= spare;
    }
    return short > 0 && swaps >= short;
  }

  /* Is the first trade with the market this turn worth something because of the link it earns?
   * With nothing left to buy, links are the last way to score. */
  const marketLink = (view, plan) =>
    ((view.level.schemes || plan === NO_PLAN) && !view.state.tradedThisTurn.market ? linkWorth(view, view.id) : 0);

  /* What a swap of cards brings, in rolls. A hand below the limit counts too. */
  function swapGain(view, pay, take) {
    const n = S.handSize(view.me);
    return outcome(view, view.me.hand) - outcome(view, swap(view.me.hand, pay, take)) +
      risk(view, n) - risk(view, n - size(pay) + size(take));
  }

  /* Trade with the market if that finishes the plan, or its first piece, right now. Otherwise
   * only if the swap pays for itself: a hand below the limit, or a trade link that matters. */
  function market(view, plan) {
    const { state, id, me } = view;
    const rates = Object.fromEntries(RES.map(r => [r, S.marketRate(state, id, r)]));
    const trade = (give, get) => ({ type: 'marketTrade', player: id, give, get });
    for (const price of [plan.price, IT.COSTS[plan.piece] || NOTHING]) {
      if (!marketCovers(view, price, rates)) continue;
      const spare = r => (me.hand[r] - (price[r] || 0)) / rates[r];
      return trade(best(RES.filter(r => spare(r) >= 1), spare), best(RES.filter(r => spare(r) < 0), r => -view.income[r]));
    }
    const link = marketLink(view, plan), gain = ([give, get]) => swapGain(view, { [give]: rates[give] }, { [get]: 1 }) + link;
    const swaps = RES.filter(r => me.hand[r] >= rates[r])
      .flatMap(give => RES.filter(r => r !== give && state.supply[r] > 0).map(get => [give, get]));
    const pick = best(swaps, gain);
    return pick && gain(pick) > 0.3 * view.perCard ? trade(...pick) : null;
  }

  /* The offer of a shipwreck, if one that I can reach helps. It is open once a round, so there is
   * no reason to wait for a better moment. */
  function wreck(view, plan) {
    const { state, id, me } = view, { wreckTrade } = IT.Rules.actions;
    if (!wreckTrade || !state.wrecks.length) return null;
    const gain = i => {
      const { give, get } = state.wrecks[i];
      return swapGain(view, { [give.res]: give.n }, { [get.res]: get.n });
    };
    const open = S.wrecksOf(state, id).map(i => ({ type: 'wreckTrade', player: id, wreck: i }))
      .filter(a => wreckTrade.validate(state, a) === null);
    const pick = best(open, a => gain(a.wreck));
    return pick && gain(pick.wreck) + marketLink(view, plan) > 0.2 * view.perCard ? pick : null;
  }

  /* ---- Development cards ---------------------------------------------------------------- */

  const canPlay = (view, card) => !IT.Cards.playBlocker(view.state, { player: view.id, card });
  const playCard = (view, card, more) => ({ type: 'playCard', player: view.id, card, ...more });

  /* Is the raider costing me cards where it stands now? */
  function raided(view) {
    const { state, id } = view;
    return state.tiles[state.raider].token !== null &&
      topoOf(state).hexes[state.raider].vertices.some(v => state.buildings[v] && state.buildings[v].player === id);
  }

  /* Before the dice: only a raider on my land, or a hand at risk, is worth a card. */
  function beforeRoll(view) {
    const { state, id, me, level } = view;
    if (AI.random() < level.cards) {
      const scout = raided(view) && canPlay(view, 'scout');
      const exposed = S.handSize(me) > IT.HAND_LIMIT || (raided(view) && !scout);
      if (exposed && !S.isGuarded(state, id) && canPlay(view, 'guard')) return playCard(view, 'guard');
      if (scout) return playCard(view, 'scout');
    }
    return { type: 'roll', player: id };
  }

  const MARKET_DAY = Object.fromEntries(RES.map(r => [r, 2]));

  /* Cards that help to buy something this turn. */
  function playForPlan(view, plan) {
    const { state, me } = view;
    if (canPlay(view, 'surge')) {
      const now = outcome(view, me.hand);
      const pairs = RES.flatMap((a, i) => RES.slice(i).map(b => [a, b]))
        .filter(([a, b]) => state.supply[a] >= (a === b ? 2 : 1) && state.supply[b] > 0);
      const gain = ([a, b]) => now - outcome(view, swap(swap(me.hand, NOTHING, { [a]: 1 }), NOTHING, { [b]: 1 }));
      const take = best(pairs, gain);
      if (take && gain(take) > 2.2 * view.perCard) return playCard(view, 'surge', { take });
    }
    if (canPlay(view, 'marketday') && marketCovers(view, plan.price, MARKET_DAY)) return playCard(view, 'marketday');
    if (canPlay(view, 'builder') && view.options.some(o => o.piece === 'road')) return playCard(view, 'builder');
    return null;
  }

  /* Cards to round off a turn with. */
  function playLate(view) {
    if (canPlay(view, 'guard') && risk(view, S.handSize(view.me)) > 0) return playCard(view, 'guard');
    if (canPlay(view, 'scout')) return playCard(view, 'scout');
    return null;
  }

  /* ---- Trading with rivals -------------------------------------------------------------- */

  /* What one more trade link is worth to a player, in my rolls. The two points for the largest
   * network are only worth paying for in a close race: to take the lead, or to keep it. */
  function linkWorth(view, id) {
    const { network, players } = view.state, mine = players[id].links;
    const rival = Math.max(...players.filter(p => p.id !== id).map(p => p.links));
    const gap = network.player === id ? 1 + mine - rival : Math.max(IT.NETWORK_MIN, network.links + 1) - mine;
    return view.perPoint / (1 + gap) ** 2;
  }

  /* What trading with this rival does to the race for the network, once per rival and turn. */
  function linkGain(view, rival) {
    const { state, id, level } = view;
    const partner = state.current === id ? rival : id; // the one whose turn it is not
    if (!level.schemes || state.tradedThisTurn['rival' + partner]) return 0;
    return linkWorth(view, id) - linkWorth(view, rival) * threat(view, rival);
  }

  const shunned = (view, rival) => S.score(view.state, rival).visible >= view.level.shun * view.state.limits.goal;

  /* Did I make this very offer during the last few turns? The log remembers. */
  function offered(view, give, get, turns) {
    const { state, id } = view, line = ' ' + IT.Trading.terms({ give, get }) + '.';
    return state.log.some(l => l.player === id && l.kind === 'trade' && l.turn > state.turn - turns && l.text.endsWith(line));
  }

  /* Who is worth asking? Nobody hears the same offer two turns running. People only hear the
   * first offer of a turn, only when they could say yes, and not again for three rounds. */
  function partners(view, give, get) {
    const { state, id, players } = view;
    if (offered(view, give, get, players + 1)) return [];
    return state.players.filter(p => {
      if (p.id === id || !S.handSize(p) || shunned(view, p.id)) return false;
      return !p.human || (state.settings.offers && state.proposalsMade === 0 &&
        S.canAfford(p, get) && !offered(view, give, get, 3 * players + 1));
    }).map(p => p.id);
  }

  /* A guess from public facts: does this rival hold `get`, and would `give` help them more?
   * Their income shows what they collect and what one more card of each kind is worth to them. */
  function chanceOfYes(view, rival, give, get) {
    const { state } = view;
    if (!view.tastes[rival]) {
      const income = incomeOf(state, rival), rates = ratesOf(state, rival), fill = rollsUntil(BASKET, NOTHING, income, rates);
      const worth = {};
      for (const r of RES) worth[r] = fill - rollsUntil(BASKET, { ...NOTHING, [r]: 1 }, income, rates);
      view.tastes[rival] = { income, total: size(income) + 0.01, worth };
    }
    const { income, total, worth } = view.tastes[rival];
    const gives = RES.find(r => give[r]), gets = RES.find(r => get[r]);
    const holds = 1 - (1 - income[gets] / total) ** S.handSize(state.players[rival]);
    return (0.05 + holds) * Math.min(1, 0.7 * give[gives] * worth[gives] / (worth[gets] + 0.01));
  }

  /* Offer one or two cards for one that helps, if somebody looks likely to agree. */
  function offer(view) {
    const { state, id, me, level } = view;
    if (state.proposalsMade >= level.offers || AI.random() > level.offerOdds) return null;
    const now = outcome(view, me.hand);
    let top = null, high = 0;
    for (const get of RES) for (const give of RES) for (const n of [1, 2]) {
      if (give === get || me.hand[give] < n) continue;
      const pay = { [give]: n }, take = { [get]: 1 };
      const gain = now - outcome(view, swap(me.hand, pay, take)) - (n - 1) * 0.3 * view.perCard;
      if (gain < level.margin * view.perCard) continue;
      const to = partners(view, pay, take);
      const hope = Math.max(0, ...to.map(p => chanceOfYes(view, p, pay, take)));
      const score = hope < level.hope ? 0 : gain * hope;
      if (score > high) { high = score; top = { type: 'proposeTrade', player: id, give: pay, get: take, to }; }
    }
    return top;
  }

  /* Answer a rival's offer: yes if it brings my own victory closer. Whoever asks the same again
   * in the same turn gets the same answer. */
  function reply(view) {
    const { state, id, me, level } = view, o = state.proposal;
    const helps = () => {
      if (shunned(view, o.from)) return false;
      const gain = outcome(view, me.hand) - outcome(view, swap(me.hand, o.get, o.give)) +
        0.3 * view.perCard * (size(o.give) - size(o.get)) + linkGain(view, o.from);
      return gain > 0.5 * level.margin * view.perCard && AI.random() >= level.noise / 2;
    };
    return { type: 'replyTrade', player: id, accept: S.canAfford(me, o.get) && (IT.Trading.answerTo(state, id, o) ?? helps()) };
  }

  /* Everyone has answered: trade with the least dangerous rival who agreed. */
  function settle(view) {
    const { state, id } = view, o = state.proposal;
    const willing = o.to.filter(p => o.replies[p]);
    if (!willing.length) return { type: 'cancelTrade', player: id };
    return { type: 'closeTrade', player: id, with: best(willing, p => linkGain(view, p) - threat(view, p)) };
  }

  /* ---- One move ------------------------------------------------------------------------- */

  const LAZY_HAND = 10; // nobody stops early with more cards than this, or easy rivals would pile up 30

  /* The main phase: build, then look for ways to afford the plan, then hand over. */
  function mainMove(view) {
    const { state, id, level } = view, end = { type: 'endTurn', player: id };
    if (state.freeRoads > 0) {
      const road = best(view.options.filter(o => o.piece === 'road'), o => -time(view, o, view.me.hand));
      if (road) return road.action;
      // No goal needs a road, so simply make the longest route longer.
      const edge = best(S.roadSpots(state, id), e => S.roadLength({ ...state, roads: { ...state.roads, [e]: id } }, id));
      return { type: 'buildRoad', player: id, edge };
    }
    if (AI.random() < level.idle && S.handSize(view.me) <= LAZY_HAND) return end;
    const plan = choose(view), alert = AI.random() < level.cards;
    return buy(view, plan) || (alert && playForPlan(view, plan)) || wreck(view, plan) || offer(view) ||
      market(view, plan) || (alert && playLate(view)) || end;
  }

  /* The legal moves of a player whose time is over, one at a time: what has to be done is done
   * well, and nothing else is begun, so that the turn soon ends. Null if nobody waits for them. */
  function timeout(state, id) {
    const a = (type, more) => ({ type, player: id, ...more });
    if (state.proposal && state.proposal.from === id) return a('cancelTrade'); // also while others still think
    if (!S.waitingOn(state).includes(id)) return null;
    if (state.proposal) return a('replyTrade', { accept: false });
    if (state.phase === 'roll' || state.phase === 'main') return a(state.phase === 'roll' ? 'roll' : 'endTurn');
    return checked(state, id, decide(state, id, LEVELS.hard));
  }

  function decide(state, id, level) {
    const view = look(state, id, level);
    if (state.phase === 'setup') return state.setup.need === 'outpost' ? openOutpost(view) : openRoad(view);
    view.options = listOptions(view);
    if (state.proposal) return state.proposal.from === id ? settle(view) : reply(view);
    return { roll: beforeRoll, discard, raider: sendRaider, steal, main: mainMove }[state.phase](view);
  }

  /* A plain legal move for every situation. Nothing is known to need it, but a game should
   * never hang because a computer player had a bad idea. */
  function fallback(state, id) {
    const a = (type, more) => ({ type, player: id, ...more });
    if (state.proposal) return state.proposal.from === id ? a('cancelTrade') : a('replyTrade', { accept: false });
    switch (state.phase) {
      case 'setup':
        if (state.setup.need === 'outpost') return a('setupOutpost', { vertex: S.outpostSpots(state, id)[0] });
        return a('setupRoad', { edge: topoOf(state).vertices[state.setup.vertex].edges.find(e => state.roads[e] === undefined) });
      case 'roll': return a('roll');
      case 'discard': {
        const cards = S.emptyHand();
        for (let due = state.discards[id]; due > 0; due--) cards[RES.find(r => state.players[id].hand[r] > cards[r])]++;
        return a('discard', { cards });
      }
      case 'raider': return a('moveRaider', { hex: state.raider ? 0 : 1 });
      case 'steal': return a('steal', { target: state.stealFrom[0] });
      default: return a('endTurn');
    }
  }

  function checked(state, id, action) {
    if (IT.Rules.validate(state, action) === null) return action;
    AI.misfires++;
    return fallback(state, id);
  }

  const next = (state, id) => checked(state, id, decide(state, id));

  /* `random` can be replaced to make games repeatable. `misfires` counts how often the
   * fallback was needed; the tests insist that it stays at zero. */
  const AI = IT.AI = { random: Math.random, next, timeout, misfires: 0 };
})(globalThis.IT = globalThis.IT || {});
