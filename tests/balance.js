/* balance.js: plays many games between computer players and prints how they went, one line for each kind of game.
 * For tuning limitsFor() in gameState.js and the sizes in config.js. It is not part of `npm test`.
 *
 *   node tests/balance.js                                          every number of players on the island that suits it
 *   node tests/balance.js --players 5,7 --map large,massive        every combination of these
 *   node tests/balance.js --goal 10,20 --abundance 25,100 --games 50 --level hard --rounds 300
 *
 * A game that has no winner after --rounds rounds counts as stuck. The columns:
 *   turns, rounds    middle and slowest tenth of the games that ended. A round is one turn for everybody
 *   stuck            games without a winner
 *   sites            outposts and havens of one player at the end
 *   dry              rolls where the supply could not pay for a resource, per game
 *   lost             how many of the collected cards went to the raider's 7, in percent
 *   out              players who had used up their roads, outposts or havens at the end, in percent of all
 *   deck             games in which the card deck ran out, in percent
 *   wins by seat     in percent
 */
'use strict';

const { load, playGame } = require('./load.js');

const IT = load();
const options = { players: '2,3,4,5,6,7', map: 'auto', abundance: '25', goal: '10', games: '20', level: 'normal', rounds: '200' };
for (let i = 2; i < process.argv.length; i += 2) {
  const name = process.argv[i].replace(/^--/, '');
  if (!(name in options) || process.argv[i + 1] === undefined) {
    console.error('Use ' + Object.entries(options).map(([key, usual]) => `--${key} ${usual}`).join(' '));
    process.exit(1);
  }
  options[name] = process.argv[i + 1];
}
const list = name => options[name].split(',').map(x => (/^\d+$/.test(x) ? Number(x) : x));
const games = Number(options.games), sum = values => values.reduce((n, x) => n + x, 0);

/* `map` is a key of IT.MAPS, 'auto' or a number of tiles. */
function series({ players, map, abundance, goal }) {
  const settings = { abundance, goal, ...(typeof map === 'number' ? { map: 'custom', tiles: map } : { map }) };
  const turns = [], wins = Array(players).fill(0), total = { sites: 0, dry: 0, lost: 0, collected: 0, out: 0, deck: 0 };
  let tiles;
  for (let seed = 1; seed <= games; seed++) {
    const { state, winner } = playGame(IT, {
      players, settings, levels: options.level, seed, maxTurns: players * Number(options.rounds),
      onMove(s, action, events) {
        if (action.type === 'discard') total.lost += sum(Object.values(action.cards));
        if (events.some(e => e.type === 'roll')) {
          for (let i = s.log.length - 1; s.log[i].kind !== 'roll'; i--) if (s.log[i].text.startsWith('The supply ')) total.dry++;
        }
      }
    });
    tiles = state.tiles.length;
    if (winner !== null) { turns.push(state.turn); wins[winner]++; }
    total.sites += Object.keys(state.buildings).length / players;
    total.collected += sum(state.players.map(p => p.stats.collected));
    total.out += state.players.filter(p => Object.values(IT.State.piecesLeft(state, p.id)).some(n => n === 0)).length / players;
    total.deck += state.deck.length === 0;
  }
  turns.sort((a, b) => a - b);
  const at = share => turns[Math.round(share * (turns.length - 1))] ?? NaN, percent = (n, of) => (100 * n / of).toFixed(0);
  return [players, `${map} ${tiles}`, abundance, goal, at(0.5), at(0.9), (at(0.5) / players).toFixed(1), (at(0.9) / players).toFixed(1), games - turns.length,
    (total.sites / games).toFixed(1), (total.dry / games).toFixed(1), percent(total.lost, total.collected), percent(total.out, games), percent(total.deck, games),
    wins.map(w => percent(w, games).padStart(2)).join(' ')];
}

const WIDTHS = [7, 13, 9, 4, 5, 5, 6, 6, 5, 5, 5, 4, 3, 4], row = cells => cells.map((x, i) => String(x).padStart(WIDTHS[i] || 0)).join('  ');
console.log(`${games} games per line, all ${options.level}`);
console.log(row(['players', 'map, tiles', 'abundance', 'goal', 'turns', '90%', 'rounds', '90%', 'stuck', 'sites', 'dry', 'lost', 'out', 'deck', 'wins by seat']));
const began = Date.now();
for (const goal of list('goal')) for (const abundance of list('abundance')) for (const players of list('players')) for (const map of list('map')) {
  console.log(row(series({ players, map, abundance, goal })));
}
console.log(`Fallback moves needed: ${IT.AI.misfires}. Time: ${((Date.now() - began) / 1000).toFixed(1)} s`);
