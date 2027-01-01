/* simulate.js: lets the computer players play each other and reports how it went.
 *
 *   node tests/simulate.js          60 games per line
 *   node tests/simulate.js 200      more games, steadier numbers
 */
'use strict';

const { load, playGame } = require('./load.js');

const games = Math.max(1, Number(process.argv[2]) || 60);
const IT = load();
const percent = (n, of) => (100 * n / of).toFixed(0).padStart(3) + '%';

/* Turns are individual turns: one round of a 4-player game is 4 turns. */
function lengths(players, level) {
  const turns = [], wins = Array(players).fill(0);
  let busiest = 0;
  for (let seed = 1; seed <= games; seed++) {
    const game = playGame(IT, { players, levels: level, seed });
    turns.push(game.turns);
    wins[game.winner]++;
    busiest = Math.max(busiest, game.busiest);
  }
  turns.sort((a, b) => a - b);
  const at = share => String(turns[Math.round(share * (games - 1))]).padStart(4);
  const mean = (turns.reduce((n, t) => n + t, 0) / games).toFixed(0).padStart(4);
  console.log(`${players} players  ${level.padEnd(6)}  ${mean} ${at(0.5)} ${at(0.1)} ${at(0.9)} ${at(1)}   ${String(busiest).padStart(5)}        ${wins.map(w => percent(w, games)).join(' ')}`);
}

/* Two levels at one table. Seats alternate from game to game, so neither side has an edge. */
function duel(players, a, b) {
  const wins = { [a]: 0, [b]: 0 };
  for (let seed = 1; seed <= games; seed++) {
    const levels = Array.from({ length: players }, (_, seat) => ((seat + seed) % 2 ? a : b));
    wins[levels[playGame(IT, { players, levels, seed: 1000 + seed }).winner]]++;
  }
  console.log(`${players} players  ${a.padEnd(6)} ${percent(wins[a], games)}   ${b.padEnd(6)} ${percent(wins[b], games)}`);
}

const began = Date.now();
console.log(`Game length in turns, ${games} games per line`);
console.log('                   mean  med  10%  90%  max   most actions  wins by seat');
console.log('                                              in one turn');
for (const players of [2, 3, 4]) for (const level of ['easy', 'normal', 'hard']) lengths(players, level);
console.log(`\nWins at mixed tables, ${games} games per line`);
for (const players of [2, 4]) for (const [a, b] of [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']]) duel(players, a, b);
console.log(`\nFallback moves needed: ${IT.AI.misfires}. Time: ${((Date.now() - began) / 1000).toFixed(1)} s`);
