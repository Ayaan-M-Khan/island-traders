# Island Traders

<!-- demo-link -->

A browser strategy game about settling a small hex-tile island. Play alone against one to three computer rivals, or online with friends who join your room with a code. Collect resources from dice rolls, build roads, outposts and havens, trade, and be the first to reach 10 victory points.

![The game board in round 16, with the island, the players, the log and the dashboard](docs/screenshots/game.jpg)

## Features

- A 19-tile illustrated island with balanced, random or charted (fixed) layouts
- 2 to 4 players in any mix of people and bots. Every bot has its own level: easy, normal or hard
- Online rooms with a five-character code or a link, a waiting room where the host fills empty seats with bots or leaves them out, hidden hands, and trades between people. No account needed
- Opening placement you choose yourself, or a quick start
- Five resources: timber, grain, clay, ore and sheep
- Trading with the market, offers to rivals, and offers from them
- A raider, six kinds of development card, and awards for the longest road and the largest trading network
- A game log, tooltips that explain costs and say why something is unavailable, and an in-game rules page
- Pause, restart on the same island, adjustable pace, and a tactile Web Audio sound system with optional ocean ambience and a dedicated Audio Settings mixer
- The game saves itself in the browser, so you can close the page and carry on later
- Playable with a mouse, by touch or entirely from the keyboard
- On phones and tablets one screen that does not scroll, upright or on its side: pinch to zoom, drag to move the map, sheets for building, trading and cards
- Installs as an app on phones and computers, and then plays alone without a network
- Dice with bounce and dust, drifting clouds and showers over the sea, and confetti for the winner. All of it rests if your device asks for less motion
- Nothing to install and no build step

## How to play

Each turn, roll the dice, then build, trade and play cards as you like, and end your turn. Every tile with the rolled number pays each neighbouring outpost 1 card and each haven 2 cards. The supply holds 19 cards of each resource. If it cannot pay everyone owed a resource, nobody receives it, unless only one player is owed, who takes what is left.

In the opening, each player places two outposts, each with an adjoining road, in forward and then reverse order. The second outpost collects one card from each neighbouring resource tile. Buildings need at least one empty corner between them.

### Building costs

| Build | Timber | Clay | Grain | Sheep | Ore | Pieces per player |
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

A rival's building breaks a road at that corner. An award holder keeps it on a tie.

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

### Controls

On a touch screen the first tap on the map shows the piece, and a bar asks before it is placed (this can be switched off in the settings). Two fingers zoom, one finger moves the map, and holding a button explains it. With a mouse, the wheel zooms. Keyboard shortcuts, which can be switched off in the settings:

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
| + and - | Zoom the map |
| 0 | Show the whole island |
| Esc | Cancel |

## Playing online

![The waiting room with its code, two people and two bots](docs/screenshots/waiting-room.jpg)

1. Choose **Play Online**, type your name and press **Open a Room**.
2. Send the code or the link to up to three friends. They type the code under **Join a room**, or just open the link.
3. Choose how many play, and press **Start Game** when everybody is there.
   - With **Fill empty seats with AI** switched on, bots take every free seat.
   - With it switched off, only the people in the room play, and there must be at least two of you. You can still add bots one at a time, remove them, and choose a level for each.

Good to know:

- The game runs in the browser of the player who opened the room, the host. The host has to keep that tab open. If the host's phone falls asleep or shows another app, the game waits and goes on when they are back.
- Somebody who reloads the page or loses the connection gets their seat back. After 20 seconds the computer plays for them until they return.
- A friend who comes late can take over from a bot with the same code.
- Only the host can pause, restart or start another game.
- The host's browser knows everybody's cards, so play with people you trust.

### How the browsers find each other

The game tries two ways at once, so one code works for everybody, wherever they opened the page:

- **Through the game's own server**, when the page comes from `npm start`, Google AI Studio or Cloud Run. The server passes the messages on and never writes them down.
- **Directly, from browser to browser**, for example on GitHub Pages. A free public service, [PeerServer Cloud](https://peerjs.com/server/cloud), introduces the browsers to each other. The game's messages [do not pass through a server](https://peerjs.com/client/faq) unless there is no direct way. Then a PeerJS relay passes them on, encrypted.

Neither way needs an account or a key. The free service comes without a promise: it can be down ([status page](https://status.peerjs.com)), and some school or company networks block it.

### If it does not connect

1. Compare the code, and ask the host whether their tab is still open.
2. Reload the page. You get your seat back.
3. If the browser asks whether the page may reach devices in your local network, allow it.
4. Try another network, such as a phone hotspot, or let somebody else open the room.
5. Use a server of your own, as described below.

## On a phone

![A phone: the map with its dock, and the sheet for building](docs/screenshots/phone.jpg)

Open the page in Safari or Chrome. To have it on the home screen like an app:

- **iPhone and iPad:** tap Share, then **Add to Home Screen**.
- **Android:** use **Install** in the menu of the game, or **Install app** in the browser's menu.
- **Computer:** Chrome and Edge show an install button in the address bar.

Installing needs a page that comes from `https://`, such as GitHub Pages or a published AI Studio app.

On an iPhone the game's sound starts with your first tap, mixes with your music, and is silent while the phone is muted.

## Running it

**Without a server.** Open `index.html` by double-clicking it. Everything works, including online rooms, except that there is no link to share, only the code.

**With its own server.** You need [Node.js](https://nodejs.org) 18 or later. There is nothing to install:

```sh
npm start
```

Open <http://localhost:3000>. For friends in the same Wi-Fi, the server also prints an address that starts with the number of your computer. Open the room at that address yourself, so that the invitation link works for them too. If your firewall asks about Node.js, allow it. To try online play alone, use up to five tabs of one browser.

## Deploying

### GitHub Pages

There is no build step, so any static host works. For GitHub Pages:

1. Push the repository to GitHub.
2. Open **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the `/ (root)` folder, then save.

### Google AI Studio

These steps follow Google's documentation. The import has not been tried with this repository yet.

1. Open [Google AI Studio](https://aistudio.google.com), sign in and go to **Build**.
2. In the prompt box, open the **Add files** (**+**) menu and choose [**Import from GitHub**](https://ai.google.dev/gemini-api/docs/aistudio-build-mode). Connect GitHub if it asks, and pick `island-traders`.
3. Paste this text into the prompt box before you start:

   > This is a finished game in plain HTML, CSS and JavaScript, with a small Node.js server and no dependencies. Keep it exactly as it is. Do not convert it to React, TypeScript, Vite, Express or ES modules, and do not move, rename, merge or rewrite any file. To start the preview, run `npm run dev`. It runs `node server.js`, which serves index.html and the online rooms on port 3000. For publishing, use `npm run build` and `npm start` from package.json. The game needs no API key, no Gemini, no database and no sign-in. Change a file only when I ask for something specific.

4. Wait for the preview. Open a room, open the preview in a second tab, and join with the code.
5. To play with friends, press [**Publish**, then **Get Started**, then **Publish App**](https://ai.google.dev/gemini-api/docs/aistudio-deploying). Open the address you get, and open the room there, so that the invitation link leads to the public page.
6. Open that address in a private window as well, to see what a friend without your account sees.

If AI Studio has rewritten the game all the same, do not send its changes back to GitHub. Delete the app there and import it again.

Known limits:

- **The preview is private.** [Apps are private at first](https://ai.google.dev/gemini-api/docs/aistudio-build-mode), and people you share one with can also see and copy its code. A link copied inside the preview leads only to the preview.
- **Only one copy of the server may run**, because rooms live in its memory. In the free Starter Tier, [Google sets this for you](https://cloud.google.com/blog/topics/developers-practitioners/the-starter-tier-for-google-ai-studio-explained). In a Google Cloud project of your own, set the maximum number of instances to 1.
- **The Starter Tier has limits.** It allows [two apps without a billing account](https://ai.google.dev/gemini-api/docs/aistudio-deploying), but not for Google Workspace accounts or for accounts that have or had paid Google Cloud billing. It includes [10 GiB of traffic a month](https://cloud.google.com/blog/topics/developers-practitioners/the-starter-tier-for-google-ai-studio-explained). A game with four people uses about 5 MB.
- **Otherwise it can cost money.** Cloud Run counts the time in which somebody has a room open. See [its prices](https://cloud.google.com/run/pricing).
- **The import is new and sometimes fails**, for example with ["Failed to create user snapshot"](https://discuss.ai.google.dev/t/google-ai-studio-github-pull-push-and-import-fail-with-failed-to-create-user-snapshot/186977). Try again later.
- **The preview stays blank?** It needs cookies. Try [an Incognito window without extensions](https://discuss.ai.google.dev/t/google-ai-studio-preview-broken-for-over-a-week-dev-redirect-loop-and-pre-http-404/216085).

### Google Cloud Run

[Cloud Run](https://docs.cloud.google.com/run/docs/deploying-source-code) may cost money. With the `gcloud` command:

```sh
gcloud run deploy island-traders --source . --allow-unauthenticated --max-instances 1 --timeout 3600 --concurrency 1000
```

Keep `--max-instances 1`, for the reason above. After a restart of the server, rooms come back by themselves as long as the host's page is open.

## Project structure

```text
index.html          Page shell
styles.css          Theme and responsive layout
src/
  config.js         Names, costs and tunable numbers
  board.js          Hex geometry and board generation
  migrate.js        Opens games and rooms that earlier versions have saved
  gameState.js      The central game state, read-only queries, and what each player may see
  rules.js          Every action: validate, then apply. Dice, building, raider, victory
  trading.js        Market, rival offers and trade links
  cards.js          Development cards
  ai.js             Computer players
  icons.js          Small icons
  boardArt.js       Terrain, pieces and sea, drawn in SVG
  cardArt.js        Development card pictures and dice
  scenes.js         Menu, harbour and victory scenes
  celebration.js    Confetti and sparkles for the result
  weather.js        Clouds and showers over the sea
  camera.js         Zooming and moving the map
  render.js         Draws the board and handles choosing places on it
  audioConfig.js    Audio preferences, mixing math, throttling and event routing
  audio.js          Tactile Web Audio sound effects and optional island ambience
  net.js            Carries messages between the browsers in a room
  room.js           Online rooms: seats, codes, coming back, and who may see what
  dialogs.js        Trading, settings, rules, menu and result dialogs
  lobby.js          The dialog for playing online
  audioDialog.js    Dedicated Audio Settings mixer, category toggles and previews
  ui.js             Panels, buttons, tooltips, log and shortcuts
  device.js         Installing, sleeping phones and what an app remembers
  sheets.js         The sheets of the small screen: building, cards, log, players, more
  main.js           Game loop, computer turns, saving and startup
sw.js               Starts the installed game without a network, and updates it
manifest.webmanifest, icons/   What a phone needs to install the game
server.js           Optional server: hands out the files and passes room messages on
vendor/             PeerJS, for direct connections between browsers
tests/              Automated tests and a game simulator
AGENTS.md           Notes for coding assistants that work on the project
docs/               Screenshots, and the three mockups the interface was built from
```

Every move, by you, a friend or a computer player, is an action passed to `IT.Rules.perform(state, action)`. It is checked first and applied only if it is legal. The screen is then redrawn from the state. Online, only the host's browser does this. It sends every guest a copy of the state without the secrets of the other players.

## Tests

```sh
npm test                     # rules, trading, cards, scoring, saves, audio, effects, whole simulated games, and the server
node tests/simulate.js       # average game length and win rates by difficulty
```

The browser tests need [Playwright](https://playwright.dev) (`npm install --no-save playwright`, then `npx playwright install chromium`). Without it they are skipped.

```sh
node --test tests/browser/flows.js      # the ten main gameplay flows, and a whole game on a tablet
node --test tests/browser/screen.js     # the game screen on phones, tablets and computers, keyboard, tooltips
node --test tests/browser/board.js      # the map under fingers, mouse and keys
node --test tests/browser/dialogs.js    # trading, results, settings and the waiting room
node --test tests/browser/seats.js      # every mix of people and bots, levels, and rooms from version 1
node --test tests/browser/online.js     # rooms with several browsers: reloads, lost connections, whole games
node --test tests/browser/app.js        # installing, no network, updates, sound, and phones that sleep
```

## Technology

HTML, CSS, vanilla JavaScript, inline SVG and WebAudio, with no framework and no external assets. The only image files are the app icons in `icons/`, drawn for this game, because phones do not accept SVG there. Online play uses WebRTC through [PeerJS](https://peerjs.com) 1.5.5 (MIT licence, included in `vendor/`), or a small Node.js server without dependencies.

## Copyright and originality

Island Traders is an original, non-commercial project inspired by the genre of hex-tile trading and settlement games. Its names, artwork, rules wording and code are original. It is not affiliated with or endorsed by the makers of any commercial board game.
