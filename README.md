# Khantan

**[Play it at khantan.ai.studio](https://khantan.ai.studio/)**

A browser strategy game about settling a hex-tile island. Play alone against one to six computer rivals, or online with friends who join your room with a code. Collect resources from dice rolls, build roads, outposts and havens, trade, and be the first to reach 10 victory points, or the goal you choose.

Up to version 3.1 the game was called **Island Traders**. The repository still has that name, and games saved back then still open.

![A game for five on a large island with ports and a shipwreck, with the island, the players, the log and the dashboard](docs/screenshots/game.jpg)

## Features

- A tutorial that you play: a small practice game with the real rules, which shows each step on the real screen and never touches your own game
- Illustrated islands of 19, 37, 61 or 91 tiles, or any number in between, with a live preview before you start
- A Resource Abundance slider from Scarce to Crazy, switches that keep strong numbers apart and share them out fairly, and a charted (fixed) island
- Trading ports on the coast, and optional Shipwreck Traders with new offers every round
- 2 to 7 players in any mix of people and bots. Every bot has its own level: easy, normal or hard
- Online rooms with a five-character code or a link, a waiting room where the host fills empty seats with bots or leaves them out, hidden hands, and trades between people. No account needed
- Games to 10, 12, 15 or 20 points, with or without a limit of 30 to 120 seconds for a turn
- Opening placement you choose yourself, or a quick start
- Five resources: timber, grain, clay, ore and sheep
- Trading with the market, offers to rivals, and offers from them
- A raider, six kinds of development card, and awards for the longest road and the largest trading network
- A game log, tooltips that explain costs and say why something is unavailable, and an in-game rules page
- Pause, restart on the same island, adjustable pace, and a tactile Web Audio sound system with optional ocean ambience and a dedicated Audio Settings mixer
- The game saves itself in the browser, so you can close the page and carry on later
- Playable with a mouse, by touch or entirely from the keyboard
- On phones and tablets one screen that does not scroll, upright or on its side: pinch to zoom, drag to move the map, a minimap for large islands, sheets for building, trading and cards
- Installs as an app on phones and computers, and then plays alone without a network
- Dice with bounce and dust, drifting clouds and showers over the sea, and confetti for the winner. All of it rests if your device asks for less motion
- Nothing to install and no build step

## How to play

The quickest way in is the **Tutorial**, in the start menu and on phones also under **More**. It takes a few minutes. In short:

Each turn, roll the dice, then build, trade and play cards as you like, and end your turn. Every tile with the rolled number pays each neighbouring outpost 1 card and each haven 2 cards. The supply holds 19 cards of each resource, and more with five or more players. If it cannot pay everyone owed a resource, nobody receives it, unless only one player is owed, who takes what is left.

In the opening, each player places two outposts, each with an adjoining road, in forward and then reverse order. The second outpost collects one card from each neighbouring resource tile. Buildings need at least one empty corner between them.

### The island

You choose the island when you start a game, or the host does in the waiting room.

| Map | Tiles | Suggested for | Ports |
| --- | :-: | :-: | :-: |
| Small | 19 | 2 or 3 players | 9 |
| Standard | 19 | 3 or 4 players | 9 |
| Large | 37 | 4 or 5 players | 12 |
| Huge | 61 | 5 or 6 players | 16 |
| Massive | 91 | 6 or 7 players | 20 |

**Resource Abundance** changes which numbers lie on the tiles. The dice stay the same two dice. Compared with Classic, an average tile pays about this often:

| Scarce (0) | Classic (25) | Abundant (50) | Frenzy (75) | Crazy (100) |
| :-: | :-: | :-: | :-: | :-: |
| 0.76 times | 1 | 1.16 times | 1.29 times | 1.40 times |

These values are for islands where a 6 and an 8 may touch. Keeping them apart lowers the last three to about 1.14, 1.24 and 1.32.

With more players a game to 10 points takes fewer rounds. For six or seven, 12 or 15 points make a longer game.

### Building costs

| Build | Timber | Clay | Grain | Sheep | Ore | Pieces per player |
| --- | :-: | :-: | :-: | :-: | :-: | :-: |
| Road | 1 | 1 | | | | 15 |
| Outpost | 1 | 1 | 1 | 1 | | 5 |
| Haven (upgrades an outpost) | | | 2 | | 3 | 4 |
| Development card | | | 1 | 1 | 1 | |

Games to more points come with more pieces: 17 roads, 6 outposts and 5 havens for 12 points, 20, 7 and 6 for 15 points, and 25, 9 and 8 for 20 points.

### Scoring

The first player to reach the goal, normally 10 points, on their own turn wins.

| Source | Points |
| --- | :-: |
| Outpost | 1 |
| Haven | 2 |
| Longest road (at least 5 connected roads) | 2 |
| Largest trading network (at least 5 trade links) | 2 |
| Hidden Cache card | 1 |

A rival's building breaks a road at that corner. An award holder keeps it on a tie.

### Development cards

You may play one card per turn, and not on the turn you bought it. With five or more players the deck grows from 27 cards to 34, 41 or 48.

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
- A port belongs to whoever builds an outpost or a haven at one of its two corners. A road is not enough, and nobody else can use it.
- **3:1** means: give 3 cards of one kind, whichever you like, and take 1 of your choice. **2:1** is cheaper, but only for the resource on the sign of that port. You always get the best rate that you have.
- With Shipwreck Traders switched on, a road or building beside a wreck lets you take its offer once a round. The tide brings new offers every round.
- Tap or click a port or a wreck to see what it does and who uses it.
- You can also offer cards to rivals on your turn.
- A trade link is a point of contact that you keep for good. Your first market trade of a turn earns 1. Your first trade with each rival in a turn earns 1 link for both of you.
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
2. Send the code or the link to up to six friends. They type the code under **Join a room**, or just open the link.
3. Choose how many play, the island, the goal and the time for a turn. Everybody sees the choice. Press **Start Game** when everybody is there.
   - With **Fill empty seats with AI** switched on, bots take every free seat.
   - With it switched off, only the people in the room play. You can still add bots one at a time, remove them, and choose a level for each.
   - Nobody else there? You can start alone with bots, and friends can still join later with the code.

**Looking on.** Press **Only Watch** instead of joining. Up to ten people can follow a game that way, and they see what everybody at the table sees. Hands and hidden cards stay secret until the game is over. With **Take a Seat** they take over from a bot.

**Talking.** In the room's window you can write a message or send one of six quick reactions. They pop up on the map while you play, unless you switch that off there. Only the last 40 messages are kept.

**Playing once more.** When an online game is over, everybody can press **Play Again**. The next game begins as soon as more than half of the people who are there want it, or when the host starts it.

Good to know, when the page comes from the game's own server (`npm start`, Google AI Studio, Cloud Run):

- **The server runs the game.** Every browser, also that of the host, gets only what its player may see.
- **The host** is the player who opened the room. Only the host can change the settings, start, pause, restart and free a seat. If the host leaves or stays away too long, the next player who is there becomes the host, and everybody is told.
- **If somebody loses the connection**, the game pauses and shows who is missing and for how long it waits. The host chooses the time: off, 30 seconds, 1, 2 or 5 minutes. After that a bot plays until they are back. In a room without bots the game stays paused, until they return or the host goes on without them.
- **Going on another day:** the games you took part in are on the online screen under **Continue an online game**, in the same browser. In another browser the name alone does not give you your seat back, because it would show your cards to anybody who knows it. The host can free the seat, and then you join with the code.
- A friend who comes late can take over from a bot with the same code.

When the page comes from anywhere else, such as GitHub Pages or a folder, there is no server to run the game:

- It runs in the browser of the player who opened the room. That player stays the host and has to keep the tab open. If the phone falls asleep or shows another app, the game waits. If the tab is closed, the room is gone. Nobody else can take over.
- After 20 seconds without somebody, the computer plays for them until they return.
- The host's browser knows everybody's cards, so play with people you trust.

### How the browsers find each other

There are two ways:

- **Through the game's own server**, when the page comes from `npm start`, Google AI Studio or Cloud Run. The room is in that server, so everybody has to open the page from there. The invitation link leads to it.
- **Directly, from browser to browser**, when the page comes from a plain file server or a folder. A free public service, [PeerServer Cloud](https://peerjs.com/server/cloud), introduces the browsers to each other. The game's messages [do not pass through a server](https://peerjs.com/client/faq) unless there is no direct way. Then a PeerJS relay passes them on, encrypted.

Neither way needs an account or a key. The free service comes without a promise: it can be down ([status page](https://status.peerjs.com)), and some school or company networks block it.

### If it does not connect

1. Compare the code. Without a server, ask the host whether their tab is still open.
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

Installing needs a page that comes from `https://`, such as the app you publish from Google AI Studio.

On an iPhone the game's sound starts with your first tap, mixes with your music, and is silent while the phone is muted.

## Running it

**Without a server.** Open `index.html` by double-clicking it. Everything works, including online rooms, except that there is no link to share, only the code.

**With its own server.** You need [Node.js](https://nodejs.org) 18 or later. There is nothing to install:

```sh
npm start
```

Open <http://localhost:3000>. For friends in the same Wi-Fi, the server also prints an address that starts with the number of your computer. Open the room at that address yourself, so that the invitation link works for them too. If your firewall asks about Node.js, allow it. To try online play alone, use several tabs of one browser.

### Keeping online games through a restart

Without any setting, online games live only in the memory of the server. When it restarts they are lost, and the waiting room says so. There are two settings, and one of them is enough:

| Setting | What it does |
| --- | --- |
| `DATA_DIR` | A folder that survives a restart. The server keeps one file per room there, for 14 days. The files contain all cards, so nobody else should be able to read them. |
| `ROOM_SECRET` | At least 16 random characters. Every player's browser then keeps a copy of the room, encrypted with AES-256-GCM, which only a server with the same secret can open. After a restart the first player who returns brings the room back. This is for hosts without a lasting disk, such as Google AI Studio and Cloud Run. |

```sh
DATA_DIR=./data npm start
```

Know the limits. If the server is killed without a warning, the last three seconds of play can be missing from the copies in the browsers. After a restart somebody could bring back an old copy of a game. A newer copy replaces it as long as nobody has made a move. A room that is still open is never replaced. Set the secret where the server runs, and never put it in the repository.

## Deploying

### Google AI Studio

This is the main way to put the game on the web, and online rooms use the app's own server there.

These steps follow Google's documentation. The import has not been tried with this repository yet.

1. Open [Google AI Studio](https://aistudio.google.com), sign in and go to **Build**.
2. If the app is there already, pull the newest version from GitHub in it before you change or publish anything. Otherwise, in the prompt box, open the **Add files** (**+**) menu and choose [**Import from GitHub**](https://ai.google.dev/gemini-api/docs/aistudio-build-mode). Connect GitHub if it asks, and pick `island-traders`.
3. Paste this text into the prompt box before you start:

   > This is a finished game in plain HTML, CSS and JavaScript, with a small Node.js server and no dependencies. Keep it exactly as it is. Do not convert it to React, TypeScript, Vite, Express or ES modules, and do not move, rename, merge or rewrite any file. To start the preview, run `npm run dev`. It runs `node server.js`, which serves index.html and the online rooms on port 3000. For publishing, use `npm run build` and `npm start` from package.json. The folder `server/` belongs to server.js and has to stay. The game needs no API key, no Gemini, no database and no sign-in. Change a file only when I ask for something specific.

4. Wait for the preview. Open a room, open the preview in a second tab, and join with the code.
5. To play with friends, press [**Publish**, then **Get Started**, then **Publish App**](https://ai.google.dev/gemini-api/docs/aistudio-deploying). Open the address you get, and open the room there, so that the invitation link leads to the public page.
6. Open that address in a private window as well, to see what a friend without your account sees.

If AI Studio has rewritten the game all the same, do not send its changes back to GitHub. Delete the app there and import it again.

Known limits:

- **The preview is private.** [Apps are private at first](https://ai.google.dev/gemini-api/docs/aistudio-build-mode), and people you share one with can also see and copy its code. A link copied inside the preview leads only to the preview.
- **Only one copy of the server may run**, because rooms live in its memory. It also stops when nobody has used it for a while, and online games are then lost unless you set `ROOM_SECRET`, see [above](#keeping-online-games-through-a-restart). In the free Starter Tier, [Google sets this for you](https://cloud.google.com/blog/topics/developers-practitioners/the-starter-tier-for-google-ai-studio-explained). In a Google Cloud project of your own, set the maximum number of instances to 1.
- **The Starter Tier has limits.** It allows [two apps without a billing account](https://ai.google.dev/gemini-api/docs/aistudio-deploying), but not for Google Workspace accounts or for accounts that have or had paid Google Cloud billing. It includes [10 GiB of traffic a month](https://cloud.google.com/blog/topics/developers-practitioners/the-starter-tier-for-google-ai-studio-explained). A game with four people uses about 5 MB.
- **Otherwise it can cost money.** Cloud Run counts the time in which somebody has a room open. See [its prices](https://cloud.google.com/run/pricing).
- **The import is new and sometimes fails**, for example with ["Failed to create user snapshot"](https://discuss.ai.google.dev/t/google-ai-studio-github-pull-push-and-import-fail-with-failed-to-create-user-snapshot/186977). Try again later.
- **The preview stays blank?** It needs cookies. Try [an Incognito window without extensions](https://discuss.ai.google.dev/t/google-ai-studio-preview-broken-for-over-a-week-dev-redirect-loop-and-pre-http-404/216085).

### Google Cloud Run

[Cloud Run](https://docs.cloud.google.com/run/docs/deploying-source-code) may cost money. With the `gcloud` command:

```sh
gcloud run deploy island-traders --source . --allow-unauthenticated --max-instances 1 --timeout 3600 --concurrency 1000
```

Keep `--max-instances 1`, for the reason above. To keep online games through a restart, set `ROOM_SECRET`, for example from Secret Manager with `--set-secrets ROOM_SECRET=room-secret:latest`.

### Any other web host

There is no build step, so any host for static files works, GitHub Pages included. Online play then connects the browsers directly.

## Project structure

```text
index.html          Page shell
styles.css          Theme and responsive layout
src/
  config.js         Names, costs and tunable numbers
  board.js          Hex geometry and islands of 19 to 91 tiles
  ports.js          Where ports and wrecks lie, and what wrecks offer
  migrate.js        Opens games and rooms that earlier versions have saved
  gameState.js      The central game state, read-only queries, and what each player may see
  rules.js          Every action: validate, then apply. Dice, building, raider, victory
  trading.js        Market, rival offers and trade links
  cards.js          Development cards
  ai.js             Computer players
  icons.js          Small icons
  boardArt.js       Terrain, pieces and sea, drawn in SVG
  portArt.js        Docks, ships, wrecks and their signs
  preview.js        The picture of an island before the game, and the minimap
  cardArt.js        Development card pictures and dice
  logo.js           The name as a picture, and the sign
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
  clock.js          The time for a turn
  house.js          The choices about the island and the rules
  portDialog.js     What a port or a wreck says when you point at it
  lobby.js          The dialog for playing online
  chat.js           Talking in a room, with words and quick reactions
  audioDialog.js    Dedicated Audio Settings mixer, category toggles and previews
  ui.js             Panels, buttons, tooltips, log and shortcuts
  device.js         Installing, sleeping phones and what an app remembers
  sheets.js         The sheets of the small screen: building, cards, log, players, more
  tutorial.js       Learning the game by playing it
  main.js           Game loop, computer turns, saving and startup
sw.js               Starts the installed game without a network, and updates it
manifest.webmanifest, icons/   What a phone needs to install the game
server.js           Optional server: hands out the files and carries the messages of rooms
server/table.js     Runs the games of online rooms in that server, and keeps them
vendor/             PeerJS, for direct connections between browsers
tests/              Automated tests and a game simulator
AGENTS.md           Notes for coding assistants that work on the project
docs/               Screenshots, and the three mockups the interface was built from
```

Every move, by you, a friend or a computer player, is an action passed to `IT.Rules.perform(state, action)`. It is checked first and applied only if it is legal. The screen is then redrawn from the state. Online, only the host does this: the server, or without one the browser of the player who opened the room. It sends every guest a copy of the state without the secrets of the other players.

## Tests

```sh
npm test                     # rules, maps, ports, trading, cards, scoring, saves, audio, effects, whole simulated games, and the server
node tests/simulate.js       # average game length and win rates by difficulty
node tests/balance.js        # the same for player counts, map sizes, goals and abundance, see --help
```

GitHub runs all of this after every push and pull request: the rules and the server on Windows, macOS and Linux, and the browser tests in Chromium, Firefox and WebKit, the engine of Safari. See **Actions**. What does not run is counted and named there, with the reason. The suites `online`, `seats` and `app` do not run in WebKit after a push, because it is too slow for them on GitHub's computers. Start the workflow by hand to run them too.

The browser tests need [Playwright](https://playwright.dev): `npm install --no-save playwright@1.63.0 peer@1.0.2`, then `npx playwright install`. All of them, one suite after the other, with a report that does not hide what was skipped:

```sh
npm run test:browser                              # set BROWSER to firefox or webkit for the others
```

A single suite, where tests without a browser are skipped:

```sh
node --test tests/browser/flows.js      # the ten main gameplay flows, and a whole game on a tablet
node --test tests/browser/screen.js     # the game screen on phones, tablets and computers, keyboard, tooltips
node --test tests/browser/board.js      # the map under fingers, mouse and keys
node --test tests/browser/ports.js      # ports and shipwrecks on the map, in trades and online
node --test tests/browser/tutorial.js   # the tutorial from the first step to the last, on phones, a laptop and by keyboard
node --test tests/browser/dialogs.js    # trading, results, settings and the waiting room
node --test tests/browser/seats.js      # every mix of people and bots, levels, and rooms from version 1
node --test tests/browser/online.js     # rooms with several browsers: reloads, lost connections, whole games
node --test tests/browser/app.js        # installing, no network, updates, sound, and phones that sleep
```

## Technology

HTML, CSS, vanilla JavaScript, inline SVG and WebAudio, with no framework and no external assets. The only image files are the app icons in `icons/`, drawn for this game, because phones do not accept SVG there. Online play uses WebRTC through [PeerJS](https://peerjs.com) 1.5.5 (MIT licence, included in `vendor/`), or a small Node.js server without dependencies.

## Copyright and originality

Khantan is an original, non-commercial project inspired by the genre of hex-tile trading and settlement games. Its names, logo, artwork, rules wording and code are original. It is not affiliated with or endorsed by the makers of any commercial board game.
