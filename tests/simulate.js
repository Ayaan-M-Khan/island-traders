/* simulate.js: lets the computer players play each other and reports how it went.
 *
 *   node tests/simulate.js          60 games per line
 *   node tests/simulate.js 200      more games, steadier numbers
 *   node tests/simulate.js 60 large only the larger islands, with up to seven players
 */
'use strict';

const { load, playGame } = require('./load.js');

const games = Math.max(1, Number(process.argv[2]) || 60);
const IT = load(), large = process.argv[3] === 'large';
const percent = (n, of) => (100 * n / of).toFixed(0).padStart(3) + '%';

/* Turns are individual turns: one round of a 4-player game is 4 turns. */
function lengths(players, level, settings) {
  const turns = [], wins = Array(players).fill(0);
  let busiest = 0;
  for (let seed = 1; seed <= games; seed++) {
    const game = playGame(IT, { players, levels: level, seed, settings });
    turns.push(game.turns);
    wins[game.winner]++;
    busiest = Math.max(busiest, game.busiest);
  }
  turns.sort((a, b) => a - b);
  const at = share => String(turns[Math.round(share * (games - 1))]).padStart(4);
  const mean = (turns.reduce((n, t) => n + t, 0) / games).toFixed(0).padStart(4);
  console.log(`${players} players  ${level.padEnd(6)}  ${mean} ${at(0.5)} ${at(0.1)} ${at(0.9)} ${at(1)}   ${String(busiest).padStart(5)}        ${wins.map(w => percent(w, games)).join(' ')}`);
}

/* Two levels at one table. Seats alternate from game to game, so neither side has an edge. With an odd
 * number of players each side has the extra seat in half of the games. */
function duel(players, a, b, settings) {
  const wins = { [a]: 0, [b]: 0 };
  for (let seed = 1; seed <= games; seed++) {
    const levels = Array.from({ length: players }, (_, seat) => ((seat + seed) % 2 ? a : b));
    wins[levels[playGame(IT, { players, levels, seed: 1000 + seed, settings }).winner]]++;
  }
  console.log(`${players} players  ${a.padEnd(6)} ${percent(wins[a], games)}   ${b.padEnd(6)} ${percent(wins[b], games)}`);
}

const began = Date.now();

/* The size that suits each table, with the goals and the abundance that change a game the most. */
const ISLANDS = [[5, {}], [6, {}], [7, {}], [7, { map: 'large' }], [7, { goal: 20 }], [7, { abundance: 100 }], [4, { map: 'huge', goal: 15, abundance: 0 }]]
  .map(([players, settings]) => [players, { ...settings, wrecks: true }]);

console.log(`Game length in turns, ${games} games per line`);
console.log('                   mean  med  10%  90%  max   most actions  wins by seat');
console.log('                                              in one turn');
if (large) {
  for (const [players, settings] of ISLANDS) { console.log(JSON.stringify(settings)); lengths(players, 'hard', settings); }
} else for (const players of [2, 3, 4]) for (const level of ['easy', 'normal', 'hard']) lengths(players, level);
console.log(`\nWins at mixed tables, ${games} games per line`);
for (const players of large ? [5, 7] : [2, 4]) for (const [a, b] of [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']]) duel(players, a, b);
console.log(`\nFallback moves needed: ${IT.AI.misfires}. Time: ${((Date.now() - began) / 1000).toFixed(1)} s`);
