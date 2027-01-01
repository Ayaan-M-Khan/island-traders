# Changelog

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
