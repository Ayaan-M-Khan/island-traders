# Notes for coding agents

Khantan (called Island Traders until version 3) is a finished game in plain HTML, CSS and JavaScript. Please keep it that way:

- There is no framework, no bundler, no TypeScript and no build step. Do not convert it to React, Vite, Express or ES modules, and do not move, rename or merge files.
- The scripts in `src/` are classic scripts that extend one global, `IT`. `index.html` loads them in the order they need. The page must also work when it is opened straight from a folder.
- All pictures are inline SVG or CSS, drawn for this game. The app icons in `icons/` are the only exception. Do not add image files, external assets, or names and artwork from commercial board games.
- `src/audio.js` keeps iPhones working: only `wake()` and `unlock()`, inside a touch, click or key, may create the AudioContext, and it replaces one that is dead. Keep that when you change sounds.
- Screens up to 999 pixels wide, or 520 high, have a layout of their own in `styles.css` and sheets in `src/sheets.js`. Check changes at 390x844 and 844x390 too.
- A saved game has a `version`. If its form changes, add a step to `src/migrate.js`.
- Islands have 19 to 91 tiles and games 2 to 7 players. Ask `IT.Board.topoOf(state)` for the geometry and `state.limits` for supply, pieces and goal, and never count on 19 tiles or four seats.
- `src/rules.js` is the only door through which a game changes. Everything else reads the state and sends actions.
- `server.js` needs nothing but Node.js 18 or later. It serves the files and passes on the messages of online rooms. It listens on port 3000, or on `PORT`. Run one copy of it, because rooms live in its memory.
- The name that players see is `IT.NAME` in `src/config.js`. Names that only machines see stay "island-traders": the repository, the keys in localStorage and the id of the relay. Renaming those would lose saved games.
- The game needs no API key, no database and no sign-in. Do not put secrets in the repository.

```sh
npm run dev        # start the server: http://localhost:3000
npm run build      # copy what a server needs to dist/
npm test           # rules, simulated games and the server
```

The README describes the browser tests. Run them after a change to the page.
