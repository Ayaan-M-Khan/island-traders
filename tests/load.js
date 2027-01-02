/* load.js: runs the game's plain browser scripts inside Node, and plays whole games. */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = path.join(__dirname, '..', 'src');
const FILES = ['config', 'themes', 'board', 'ports', 'gameState', 'migrate', 'stats', 'rules', 'trading', 'cards', 'ai'];

/* A fresh, private copy of the game every time, so that a test can replace AI.random or wrap
 * a function without disturbing the others. */
function load() {
  const outer = globalThis.IT;
  globalThis.IT = undefined;
  for (const name of FILES) {
    const filename = path.join(SRC, name + '.js');
    vm.runInThisContext(fs.readFileSync(filename, 'utf8'), { filename });
  }
  const IT = globalThis.IT;
  globalThis.IT = outer;
  return IT;
}

/* A repeatable stand-in for Math.random. */
function seeded(IT, seed) {
  const holder = { seed };
  return () => IT.Board.nextRandom(holder);
}

/* Any legal move at all, picked blindly. This player wanders into corners of the rules that
 * no sensible player would visit. */
function randomMove(IT, state, id, random) {
  const topo = IT.Board.topoOf(state), RES = IT.RESOURCES, moves = [];
  const pick = list => list[Math.floor(random() * list.length)];
  const add = (type, more) => {
    const action = { type, player: id, ...more };
    if (IT.Rules.validate(state, action) === null) moves.push(action);
  };
  for (const v of topo.vertices) for (const type of ['setupOutpost', 'buildOutpost', 'buildHaven']) add(type, { vertex: v.id });
  for (const e of topo.edges) for (const type of ['setupRoad', 'buildRoad']) add(type, { edge: e.id });
  for (const h of topo.hexes) add('moveRaider', { hex: h.id });
  for (const p of state.players) { add('steal', { target: p.id }); add('closeTrade', { with: p.id }); }
  for (const give of RES) {
    for (const get of RES) {
      add('marketTrade', { give, get });
      add('playCard', { card: 'surge', take: [give, get] });
      const to = state.players.map(p => p.id).filter(p => p !== id && random() < 0.7);
      add('proposeTrade', { give: { [give]: 1 + Math.floor(random() * 2) }, get: { [get]: 1 }, to });
    }
  }
  for (const card in IT.CARDS) add('playCard', { card });
  if (state.discards[id]) {
    const cards = IT.State.emptyHand();
    for (let due = state.discards[id]; due > 0; due--) cards[pick(RES.filter(r => state.players[id].hand[r] > cards[r]))]++;
    add('discard', { cards });
  }
  for (const accept of [true, false]) add('replyTrade', { accept });
  for (const type of ['roll', 'buyCard', 'cancelTrade', 'endTurn']) add(type);
  // First a kind of move, then one of that kind. Otherwise roads would drown out the rest.
  const type = pick([...new Set(moves.map(m => m.type))]);
  return pick(moves.filter(m => m.type === type));
}

/* Play one game with a computer player in every seat.
 *   levels     one level for everybody, or a list with one per seat. With null everybody keeps the one from the start
 *   human      keeps seat 0 marked as the human, so that the courtesies to humans apply
 *   seats      makes it an online game: [{ name, human }]. Who has to act does so in any order
 *   chaos      lets seat 0, or online every human seat, play blindly with randomMove
 *   onMove     is called as onMove(state, action, events) after every action
 * An illegal action is an error, never something to step over. */
function playGame(IT, options = {}) {
  const { players = 4, board = 'shuffled', levels = 'normal', seed = 1, maxTurns = 1000, settings, human, seats, chaos, onMove } = options;
  const state = IT.State.create({ ...IT.DEFAULT_SETTINGS, players, board, ...settings }, seed * 7919 + 13, seed * 104729 + 7, seats);
  const random = IT.AI.random = seeded(IT, seed * 31 + 5);
  if (!seats) state.players[0].human = Boolean(human);
  if (levels) for (const p of state.players) p.level = Array.isArray(levels) ? levels[p.id] : levels;
  let actions = 0, busiest = 0, count = 0, turn = 0;

  while (state.phase !== 'over' && state.turn <= maxTurns) {
    const waiting = IT.State.waitingOn(state), id = seats ? waiting[Math.floor(random() * waiting.length)] : waiting[0];
    const blind = chaos && (seats ? state.players[id].human : id === 0);
    const action = blind ? randomMove(IT, state, id, random) : IT.AI.next(state, id);
    const result = IT.Rules.perform(state, action);
    if (!result.ok) throw new Error(result.error + ' ' + JSON.stringify(action) + ' in phase ' + state.phase);
    if (onMove) onMove(state, action, result.events);
    count = state.turn === turn ? count + 1 : 1;
    turn = state.turn;
    busiest = Math.max(busiest, count);
    actions++;
  }
  return { state, turns: state.turn, winner: state.winner, actions, busiest };
}

module.exports = { load, seeded, randomMove, playGame };
