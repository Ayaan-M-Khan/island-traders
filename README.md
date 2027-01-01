# Island Traders

<!-- demo-link -->

A browser strategy game about settling a small hex-tile island. You play against one to three computer rivals: collect resources from dice rolls, build roads, outposts and havens, trade, and be the first to reach 10 victory points.

## Features

- A 19-tile illustrated island with balanced, random or charted (fixed) layouts
- 2 to 4 players: you and computer rivals, with easy, normal and hard difficulty
- Opening placement you choose yourself, or a quick start
- Five resources: timber, grain, clay, ore and fiber
- Trading with the market, offers to rivals, and offers from them
- A raider, six kinds of development card, and awards for the longest road and the largest trading network
- A game log, tooltips that explain costs and say why something is unavailable, and an in-game rules page
- Pause, restart on the same island, adjustable pace, and synthesised sound effects
- The game saves itself in the browser, so you can close the page and carry on later
- Playable with a mouse, by touch or entirely from the keyboard, on desktop, tablet and phone screens
- No dependencies and no build step

![The main game board, with the island, players, log and controls](docs/mockups/1-main-board.jpg)

*Design mockup of the main game board. In the game itself the controls sit beside the board on a desktop screen and below it on a tablet.*

## How to play

Each turn, roll the dice, then build, trade and play cards as you like, and end your turn. Every tile with the rolled number pays each neighbouring outpost 1 card and each haven 2 cards. The supply holds 19 cards of each resource. If it cannot pay everyone owed a resource, nobody receives it, unless only one player is owed, who takes what is left.

In the opening, each player places two outposts, each with an adjoining road, in forward and then reverse order. The second outpost collects one card from each neighbouring resource tile. Buildings need at least one empty intersection between them.

### Building costs

| Build | Timber | Clay | Grain | Fiber | Ore | Pieces per player |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Road | 1 | 1 | | | | 15 |
| Outpost | 1 | 1 | 1 | 1 | | 5 |
| Haven (upgrades an outpost) | | | 2 | | 3 | 4 |
| Development card | | | 1 | 1 | 1 | |

### Scoring

The first player to reach 10 points on their own turn wins.

| Source | Points |
| --- | :-: |
| Outpost | 1 |
| Haven | 2 |
| Longest road (at least 5 connected roads) | 2 |
| Largest trading network (at least 5 trade links) | 2 |
| Hidden Cache card | 1 |

A rival's building breaks a road at that intersection. An award holder keeps it on a tie.

### Development cards

You may play one card per turn, and not on the turn you bought it.

| Card | In deck | Effect |
| --- | :-: | --- |
| Scout | 8 | Move the raider to another tile and take one random card from a rival beside it. May be played before rolling. |
| Builder | 4 | Place up to two roads this turn for free. |
| Resource Surge | 4 | Take any two resources from the supply. |
| Raider Guard | 4 | For two full rounds nobody can steal from you, you skip raider losses, and a raided tile still pays you. May be played before rolling. |
| Market Day | 3 | For the rest of the turn the market trades with you at 2:1. |
| Hidden Cache | 4 | Worth 1 point from the moment you buy it, and hidden from rivals. It is never played. |

### The raider

When a 7 is rolled, every unguarded player holding more than 7 cards discards half (rounded down). The active player then moves the raider to a different tile and takes a random card from a rival beside it. The tile under the raider produces nothing, except for guarded players.

### Trading and trade links

- The market trades 4:1. With 3 or more trade links it trades 3:1, and with Market Day 2:1.
- You can also offer cards to rivals on your turn.
- Your first market trade of a turn earns 1 trade link. Your first trade with each rival in a turn earns 1 link for both of you.
- The largest trading network award needs at least 5 links, and changes hands only when a rival has more links than the holder.

## Controls

Play with a mouse or touch. Keyboard shortcuts:

| Key | Action |
| --- | --- |
| R | Roll the dice |
| E | End turn |
| 1 | Build a road |
| 2 | Build an outpost |
| 3 | Upgrade to a haven |
| 4 | Buy a development card |
| T | Trade |
| P | Pause |
| Esc | Cancel |

## Running locally

Open `index.html` by double-clicking it. Alternatively, serve the folder with any static server:

```sh
python3 -m http.server 8000
```

Then visit <http://localhost:8000>.

## Deploying

There is no build step, so any static host works. For GitHub Pages:

1. Push the repository to GitHub.
2. Open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/ (root)` folder, then save.

## Project structure

```text
index.html          Page shell
styles.css          Theme and responsive layout
src/
  config.js         Names, costs and tunable numbers
  board.js          Hex geometry and board generation
  gameState.js      The central game state and read-only queries
  rules.js          Every action: validate, then apply. Dice, building, raider, victory
  trading.js        Market, rival offers and trade links
  cards.js          Development cards
  ai.js             Computer players
  icons.js          Small icons
  boardArt.js       Terrain, pieces and sea, drawn in SVG
  cardArt.js        Development card pictures and dice
  scenes.js         Menu and victory scenes
  render.js         Draws the board and handles choosing places on it
  audio.js          Synthesised sound effects
  dialogs.js        Trading, settings, rules, menu and result dialogs
  ui.js             Panels, buttons, tooltips, log and shortcuts
  main.js           Game loop, computer turns, saving and startup
tests/              Automated tests and a game simulator
docs/mockups/       The three visual mockups the interface was built from
```

Every move, by you or by a computer player, is an action passed to `IT.Rules.perform(state, action)`. It is checked first and applied only if it is legal. The screen is then redrawn from the state.

## Tests

With a recent version of Node.js:

```sh
node --test tests/           # rules, trading, cards, scoring and whole simulated games
node tests/simulate.js       # average game length and win rates by difficulty
```

## Technology

HTML, CSS, vanilla JavaScript, inline SVG and WebAudio. No libraries, frameworks or external assets.

## Copyright and originality

Island Traders is an original, non-commercial project inspired by the genre of hex-tile trading and settlement games. Its names, artwork, rules wording and code are original. It is not affiliated with or endorsed by the makers of any commercial board game.
