# Changelog

## 4.1.0

### Added
- **Looking on**: "Only Watch" lets up to ten people follow an online game without a seat. They see what everybody at the table can see, never a hand or a hidden card, and can take the seat of a bot later.
- **Talking in a room**, with words or one of six quick reactions. What is said pops up on the map (you can switch that off), and nobody can flood the room.
- **Playing once more**: after an online game everybody can press "Play Again". As soon as more than half of the people want it, the next game begins. The host can still decide at once.

### Changed
- GitHub runs the browser tests in Firefox and WebKit too, except the suites with whole online games in WebKit.

### Fixed
- In the waiting room the words below the picture of the island no longer run into the settings that scroll past them.
- In Firefox on a phone, the keyboard no longer covers a part of the field for the room's code now and then.
- A room for seven with six bots can be opened on the server. Before, the page stayed on "Opening your room".

### Security
An independent review of the online code led to these:
- Nobody can open a room under the code of a game that is resting on the server, and be told the secret key of whoever comes back.
- People who look on get their own wording of the log, which never names a stolen card.
- Lines that stay silent are cut, and people who look on cannot use up the places of the players.
- At most 30 offers in one turn, so that a game cannot grow without end.
- When the server has too many rooms, waiting rooms go before games.

## 4.0.0 (Khantan)

### Added
- **Online games run in the server** when the page comes from `server.js`. Every browser gets only what its player may see, and every move is checked there. So hidden cards are not in the page of anybody, and repeated, forged or late requests change nothing.
- **The room outlives its host.** If the host leaves, the next person takes over. If somebody loses the connection, the game pauses for a time that the host chooses (30 seconds to 5 minutes, or not at all), and then a bot plays until they are back.
- **Rooms come back after a restart of the server**, from files (`DATA_DIR`) or from sealed copies that only the server can read (`ROOM_SECRET`). "Continue an online game" lists the rooms in which you have played.
- **A tutorial that you play**: place, roll, collect, build, trade at a port, move the raider and win a small practice game. It works with mouse, touch and keyboard, can be left at any time, and never touches your own game.
- **Statistics after every game**: the dice against what was to be expected, resources, trades, buildings, and the points turn by turn.
- **A history of finished games**, with how long they took.
- **Calls** when it is your turn or somebody offers you a trade, island **themes**, twelve player **colours** with a mark for each player, **large board labels** and **high contrast**, all in the settings.
- Small pictures that explain who owns a port, what 3:1 and 2:1 mean and what a trade link is.
- **Ships in three levels of detail**, from a clear outline far away to rigging and cargo close up. Pointing at a port lights up its two corners.
- A narrow dashboard for laptops, and a larger map on every desk.

### Changed
- **The game is called Khantan now**, with a logo and app icons of its own. Saved games, settings and rooms carry on.
- Everything that is only decoration in the sea is quieter than the ports and wrecks that can be used.
- Large maps pinch and zoom more smoothly on phones.

### Good to know
- Where the page does not come from `server.js`, play goes directly from browser to browser as before. There the host's browser still holds the whole game, and the game waits if the host is away.

## 3.1.0

### Added
- **One person is enough to start an online room**: bots take the other seats, and friends can still join later with the code.
- **Automatic tests on GitHub** for every push and pull request: the rules and the server on Windows, macOS and Linux, and the whole game in Chromium. A skipped browser test counts as a failure there, and failed tests leave pictures.

### Fixed
- On phones, a quick second tap on plus hit the minus button that had just appeared there, and the map went back. Plus now keeps its place.
- `npm run lint` works on Windows.
- The test of a taken port failed on Windows. The server was right: Windows lets a program have a port on all addresses while another one has it only on 127.0.0.1, and the test had occupied it only there. The test also stopped the server before it could give its exit code.
- The game no longer asks Google AI Studio for the Gemini API, which it never used.

## 3.0.1

### Fixed
- **Trading ships and shipwrecks no longer cover what matters.** From the land outwards there now come the dock, the sign and the ship. Their places follow the direction of the coast and keep clear of buildings, roads, docks, other signs and other ships, on every size of island. In narrow bays a ship lies further out.
- All ships and signs stay on the map, also after a phone is turned.

### Changed
- A rope ties each sign to its dock. The numbers on the signs are larger on computers.
- Ships keep the smaller size (72%) that Ayaan gave them, with the same pictures, colors and motion.

## 3.0.0 — Larger Islands, Ports and Shipwrecks

### Added
- **Two to seven players** in any mix of people and bots, alone or online. Seats five to seven are lilac, orange and turquoise. The supply, the deck and the pieces grow with the table and the goal. A game for two to four to 10 points keeps its numbers.
- **Islands of 19, 37, 61 or 91 tiles**, or a number of your own, with a recommendation for the number of players and a live preview.
- **Resource Abundance**, a slider with five presets. It changes the numbers on the tiles, never the odds of the dice. Two switches keep 6 and 8 apart and share good numbers fairly.
- **Trading ports** on every coast: general ports at 3:1 and special ports at 2:1. The best rate counts by itself, and ports in use show the color of their owner.
- **Shipwreck Traders**, if you switch them on: wrecks with an offer for everybody who reaches them, new every round.
- **Goals** of 10, 12, 15 or 20 points, and **time limits** of 30 to 120 seconds for a turn.
- **A minimap** on large islands. On phones the first tap on a large island zooms in to aim.
- The host sets all of this in the waiting room, and everybody sees it there.

### Changed
- Computer players know ports, wrecks, larger islands and other goals. The hard level is stronger than before.
- The choices of a balanced and a random island are one kind of island with switches now. Saved games, settings and rooms of versions 1 and 2 are converted when they are opened.
- Google AI Studio is the main way to publish the game in the README.

### Kept
- Gemini's sound, weather and confetti, and its new groups for the fish and the leaping dolphins.

## 2.0.1

### Fixed
- After a long sleep, a phone could take up to eleven seconds to get back into its room. It depended on which timer woke up first.

## 2.0.0 — Bots, Sheep and Phones

### Added
- **Who plays is up to you.** Games for 2, 3 or 4 in any mix of people and bots. In a room the host switches "Fill empty seats with AI" on or off, adds and removes single bots, and sets a level for each. Everybody in the room sees who is a person and who is a bot.
- **A screen for phones and tablets**, upright and on its side: nothing scrolls, the dice and End Turn are always in reach, and building, trading, cards, log and players open as sheets that can be swiped away. It keeps clear of the notch, the Dynamic Island and the home bar.
- **A map that zooms and moves** with two fingers, one finger, the mouse wheel, buttons or keys. On a touch screen the first tap shows the piece and a bar asks before it is placed.
- **The game installs as an app** on phones and computers, and plays alone without a network.
- **Phones that fall asleep** keep their room: guests wait for the host, and everybody comes back by themselves.

### Changed
- **Fiber is Sheep now**, with its own icon, pasture, colour and sounds. Saved games and rooms of version 1 are converted when they are opened.
- The volume is the mixer's Master volume. It is also in the More sheet on phones.
- The sound starts with the first tap on iPhones, comes back after a call or the lock screen, and mixes with music.

### Kept from 1.1 to 1.2.3
- The sound system with its mixer, the animations, dice, confetti and weather below. They now run on the small screen as well.

## 1.2.3 — Ambient Ocean Weather Effects

### Added
- **Drifting Coastal Clouds & Passing Rain Showers** (`src/weather.js`, `src/render.js`, `styles.css`):
  - Hand-drawn translucent coastal cumulus clouds and matching soft ocean cloud shadows drift continuously across the sea chart without interrupting gameplay or resetting between new boards.
  - Two staggered gentle passing rain showers bring soft cool rain-cloud banks, slanted translucent rain streaks, faint atmospheric haze, and perspective ocean splash ripples tucked beneath the moving cloud and hidden naturally behind the island shoreline.
  - Completely non-interactive (`pointer-events: none`, `aria-hidden="true"`), lightweight pure SVG + CSS animations, and fully hidden under `prefers-reduced-motion: reduce`.

## 1.2.2 — Victory Confetti & Celebration Effects

### Added
- **Result Screen Particle & Confetti Celebration** (`src/celebration.js`, `src/dialogs.js`, `styles.css`):
  - Layered celebratory dual-side confetti cannons, overhead 3D-tumbling paper confetti and foil strips, curling SVG streamers, rising warm lantern embers, and 4-point star sparkles matched to the winner's seat colour (with readable edge/accent contrast adjustments for very light or dark seats).
  - Full celebratory burst when you win and a lighter festive drift when a rival wins, automatically cleaned up when finished or when the dialog closes.
  - Trophy medallion arrival pop, expanding golden halo, rotating sunburst rays, diagonal specular sheen sweep, and orbiting sparkles, plus staggered firework blooms in the golden-hour victory banner.
  - Full `prefers-reduced-motion: reduce` support and unobstructed footer buttons across desktop and mobile.

## 1.2.1 — Dynamic Dice Physics & Landing Dust

### Improved
- **Richer 3D Dice Physics & Multi-Bounce Sequence** (`src/ui.js`, `styles.css`):
  - Wrapped each die in `.die-slot` with a separated grounded `.die-shadow` that shrinks and softens mid-air and expands crisply on each wood impact.
  - Added 3D perspective tilt (`rotateX`/`rotateY`/`rotateZ`), directional separation arcs, elastic squash-and-stretch, and a three-bounce settle sequence timed to the roll audio clicks.
  - Added airborne intermediate pip cycling that locks cleanly onto the rolled value at the second bounce while keeping `aria-label` accurate immediately.
- **Particle Dust & Impact Ripples** (`src/ui.js`, `styles.css`):
  - Spawned organic warm parchment dust puffs, chalky grain specks, and flat perspective wood-impact rings beneath each die on impact and settle, with automatic cleanup and full `prefers-reduced-motion: reduce` support.

## 1.2.0 — Tabletop-Calm Animations

### Improved
- **Tactile Dice Motion** (`styles.css`, `src/ui.js`):
  - Two independent weighted ivory dice tumbles with counter-rotation, soft height shadows, and double bounces timed to the roll audio clicks.
  - Gentle roll-result arrival fade and subtle ready-state hover anticipation when hovering Roll Dice.
- **Board Piece, Raider & Production Animations** (`src/render.js`, `styles.css`):
  - Distinct piece placement feels: weighted outpost drop with a soft dust ring, two-beat haven upgrade settle with a warm gold double halo, and crisp plank snap-in for roads.
  - Smooth arched raider glide with directional lean, landing squash, dust ring, and subtle bump on the raided tile token.
  - Gently staggered token pulses, subtle paying-tile rings, and staggered floating `+1`/`+2` resource pills in isolated SVG layers so rings and pills never clear each other.
- **Resource, Card, Turn & Award Feedback** (`src/ui.js`, `styles.css`):
  - Staggered resource gain lifts with subtle number ticks, soft downward press dips when spending resources, and calm horizontal nudges when losing cards to raids or steals.
  - Cardstock draw settle for newly bought development cards, warm brass score bumps, subtle turn handoff settles on the active plaque and turn pill, and soft gold rim highlights when awards change hands.
  - Every new animation respects `prefers-reduced-motion: reduce`.

## 1.1.0 — Audio System Upgrade

### Added
- **Comprehensive Web Audio tabletop sound library** (`src/audio.js`, `src/audioConfig.js`):
  - Dice tumbling, bouncing, and wooden table landing with multiple organic variations.
  - Distinct tactile collection and spending sounds for Timber, Grain, Clay, Ore, and Fiber.
  - Unique construction cues for roads, outposts, and upgraded havens.
  - Cardstock drawing, purchasing, and per-card play sounds (Scout, Builder, Resource Surge, Raider Guard, Market Day).
  - Trade offer sent, received, accepted, rejected, canceled, market trade, and rival trade sounds.
  - Raider roll drum/horn, raider piece movement, stealing, being robbed, and discarding sounds.
  - Distinctive maritime bell turn-start notification, turn-end cue, award/victory-point chimes, new game cue, victory fanfare, sunset defeat cadence, and gentle invalid-action wood thud.
  - Subtle interface sounds for clicks, menu open/close, selections, toggles, confirmations, and cancellations.
  - Multiplayer room notifications for players joining, leaving, disconnecting, and reconnecting with reconnect deduplication.
- **Optional Island Ambience**:
  - Seamless synthesized ocean surf waves, coastal breeze, occasional distant seabirds, and soft harbor/wooden ship creaks with smooth fades.
- **Dedicated Audio Settings Panel** (`src/audioDialog.js`):
  - Accessible from **Settings → Audio Settings**.
  - Mute all toggle synced with the top-bar Sound button and Settings switch.
  - Independent volume sliders and category toggles for Master, Gameplay effects, Interface sounds, Island ambience, and Notifications.
  - Category and individual sound preview buttons, plus Reset to defaults.
  - Automatic `localStorage` persistence across sessions.
- **Audio Quality & Reliability**:
  - Short procedural tabletop wood room reverb and dynamics compressor/limiter to normalize peaks and prevent clipping.
  - Cached white/pink/brown noise and impulse response buffers (zero external files or network calls).
  - Per-sound cooldown throttling and global polyphony limits.
  - First-gesture audio unlock and tab visibility resume for iPhone Safari, Android, and desktop browsers.
- **Unit Tests**:
  - Added `tests/audio.test.js` covering configuration sanitization, persistence, gain mixing, variation selection, throttling, reconnect deduplication, and event-to-sound routing.

## 1.0.0

- Initial release of Island Traders.
