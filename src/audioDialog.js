/* audioDialog.js: dedicated Audio Settings panel matching Island Traders' native dialog design.
 *
 * Provides:
 *   - Mute All toggle (synced with top-bar Sound button and Settings -> Sound)
 *   - Master, Gameplay SFX, Interface SFX, Environmental Ambience, and Notification volume sliders
 *   - Individual category on/off switches
 *   - Category and individual sound preview buttons
 *   - Reset to default settings
 *
 * All preferences are saved locally in localStorage via IT.Audio / IT.AudioConfig.
 */
(function (IT) {
  'use strict';

  const { head, body, foot, button, draft, entry, paint } = IT.Dialogs.parts;
  const { svg } = IT.Icons;

  const pct = v => Math.round(v * 100) + '%';
  const own = () => entry('audio');
  const repaint = () => paint(own());

  const CHANNELS = [
    { key: 'gameplay', name: 'Gameplay effects', hint: 'Dice, wood pieces, resources, cards, trades and raider' },
    { key: 'ui', name: 'Interface sounds', hint: 'Clicks, menus, selections, toggles and confirmations' },
    { key: 'ambience', name: 'Island ambience', hint: 'Gentle ocean waves, coastal wind, seabirds and harbor wood' },
    { key: 'notifications', name: 'Notifications', hint: 'Your turn bell, incoming trade offers, awards and online arrivals' }
  ];

  const SAMPLES = [
    { id: 'roll', label: 'Dice' },
    { id: 'gainTimber', label: 'Timber' },
    { id: 'gainGrain', label: 'Grain' },
    { id: 'gainClay', label: 'Clay' },
    { id: 'gainOre', label: 'Ore' },
    { id: 'gainSheep', label: 'Sheep' },
    { id: 'buildRoad', label: 'Road' },
    { id: 'buildOutpost', label: 'Outpost' },
    { id: 'buildHaven', label: 'Haven' },
    { id: 'buyCard', label: 'Card' },
    { id: 'marketTrade', label: 'Trade' },
    { id: 'raider', label: 'Raider' },
    { id: 'turnStart', label: 'Your turn' },
    { id: 'award', label: 'Award' },
    { id: 'win', label: 'Victory' },
    { id: 'lose', label: 'Defeat' },
    { id: 'error', label: 'Invalid' },
    { id: 'playerJoin', label: 'Join' }
  ];

  function sliderRow(name, label, hint, value, disabled) {
    return `
      <div class="audio-slider-row${disabled ? ' is-off' : ''}">
        <label class="audio-slider-label" for="audio-${name}">${label}</label>
        <input class="audio-range" id="audio-${name}" type="range" name="${name}" min="0" max="100" step="1"
          value="${Math.round(value * 100)}" aria-label="${label} volume"${disabled ? ' disabled' : ''}>
        <output class="audio-pct" for="audio-${name}" data-pct="${name}">${pct(value)}</output>
        ${hint ? `<span class="audio-slider-hint">${hint}</span>` : ''}
      </div>`;
  }

  function channelCard(s, ch) {
    const on = !!s.categories[ch.key];
    const dimmed = s.muted || !on;
    return `
      <section class="tray audio-card${dimmed ? ' is-muted' : ''}" aria-labelledby="audio-ch-${ch.key}">
        <div class="audio-card-head">
          <div>
            <h3 id="audio-ch-${ch.key}">${ch.name}</h3>
            <p>${ch.hint}</p>
          </div>
          <div class="audio-card-actions">
            ${button('audio-preview:' + ch.key, svg('sound') + '<span>Preview</span>', 'quiet audio-preview-btn',
              ` aria-label="Preview ${ch.name}"`)}
            <label class="audio-mini-switch">
              <input type="checkbox" role="switch" name="cat:${ch.key}" aria-label="${ch.name}"${on ? ' checked' : ''}${s.muted ? ' disabled' : ''}>
              <span aria-hidden="true">${on ? 'On' : 'Off'}</span>
            </label>
          </div>
        </div>
        ${sliderRow(ch.key, ch.name, '', s[ch.key], dimmed)}
      </section>`;
  }

  function html() {
    const s = IT.Audio.getSettings();
    const note = draft().note || (s.muted ? 'All audio is muted. Turn off Mute all to hear previews and ambience.' : 'Saved automatically on this device.');
    return head('audio', 'Audio Settings') + body(
      `<div class="audio-panel">
        <div class="audio-master tray">
          <label class="field switch audio-mute-field">
            <span class="field-name">Mute all audio</span>
            <span class="field-hint">Silences effects, interface, notifications and ocean ambience</span>
            <input type="checkbox" role="switch" name="muted"${s.muted ? ' checked' : ''}>
          </label>
          ${sliderRow('master', 'Master volume', 'Scales every audio channel together', s.master, s.muted)}
        </div>
        <div class="audio-channels">
          ${CHANNELS.map(ch => channelCard(s, ch)).join('')}
        </div>
        <section class="audio-samples" aria-labelledby="audio-samples-title">
          <h3 id="audio-samples-title">Sound previews</h3>
          <p class="audio-samples-hint">Tap any button to audition its sound effect.</p>
          <div class="audio-sample-grid">
            ${SAMPLES.map(item => button('audio-preview:' + item.id, item.label, 'quiet audio-sample-btn',
              ` aria-label="Preview ${item.label} sound"`)).join('')}
          </div>
        </section>
      </div>`
    ) + foot(
      `<p class="progress${draft().note ? ' news' : ''}" role="status">${note}</p>`,
      button('audio-reset', 'Reset defaults', 'quiet'),
      button('close', 'Done')
    );
  }

  /* Sync range slider .value and percentage text after morph or reset without fighting drags. */
  function syncSliders() {
    const dlg = own();
    if (!dlg) return;
    const s = IT.Audio.getSettings();
    for (const key of ['master', 'gameplay', 'ui', 'ambience', 'notifications']) {
      const input = dlg.box.querySelector(`input[name="${key}"]`);
      const out = dlg.box.querySelector(`[data-pct="${key}"]`);
      const val = Math.round(s[key] * 100);
      if (input && document.activeElement !== input) input.value = String(val);
      if (out) out.textContent = val + '%';
    }
  }

  function note(text) {
    draft().note = text;
    repaint();
    syncSliders();
  }

  function preview(target) {
    const s = IT.Audio.getSettings();
    if (s.muted) {
      note('All audio is muted. Turn off Mute all to listen.');
      return;
    }
    IT.Audio.preview(target);
    const label = SAMPLES.find(x => x.id === target)?.label ||
      CHANNELS.find(x => x.key === target)?.name || target;
    note(`Playing preview: ${label}`);
  }

  function onInput(target) {
    if (!target || target.type !== 'range') return;
    const val = Number(target.value) / 100;
    IT.Audio.setVolume(target.name, val);
    const dlg = own();
    const out = dlg && dlg.box.querySelector(`[data-pct="${target.name}"]`);
    if (out) out.textContent = Math.round(val * 100) + '%';
  }

  function onChange(target) {
    if (!target) return;
    if (target.type === 'range') {
      IT.Audio.setVolume(target.name, Number(target.value) / 100);
      IT.Audio.playUI('select');
      return;
    }
    if (target.name === 'muted') {
      const muted = !!target.checked;
      IT.Audio.setMuted(muted);
      // Keep top-bar Sound button and Settings -> Sound switch synchronized
      if (IT.game && typeof IT.game.setSetting === 'function') {
        IT.game.setSetting('sound', !muted);
      }
      if (!muted) IT.Audio.playUI('toggleOn');
      draft().note = muted ? 'All audio is muted.' : 'Audio restored.';
      repaint();
      syncSliders();
      return;
    }
    if (target.name && target.name.startsWith('cat:')) {
      const cat = target.name.slice(4);
      IT.Audio.setCategoryEnabled(cat, !!target.checked);
      if (target.checked) {
        if (cat === 'ambience') IT.Audio.unlock();
        else IT.Audio.playUI('toggleOn');
      } else {
        IT.Audio.playUI('toggleOff');
      }
      draft().note = '';
      repaint();
      syncSliders();
    }
  }

  const commands = {
    'audio-preview': target => preview(target),
    'audio-reset'() {
      IT.Audio.resetSettings();
      if (IT.game && typeof IT.game.setSetting === 'function') {
        IT.game.setSetting('sound', true);
      }
      IT.Audio.playUI('confirm');
      draft().note = 'Audio settings reset to defaults.';
      repaint();
      syncSliders();
      const dlg = own();
      if (dlg) {
        const s = IT.Audio.getSettings();
        for (const key of ['master', 'gameplay', 'ui', 'ambience', 'notifications']) {
          const input = dlg.box.querySelector(`input[name="${key}"]`);
          if (input) input.value = String(Math.round(s[key] * 100));
        }
      }
    }
  };

  IT.Dialogs.add('audio', {
    html,
    look: 'wide',
    info: true,
    live: true,
    fits: () => true,
    draft: () => ({ note: '' }),
    input: onInput,
    change: onChange
  }, commands);
})(globalThis.IT = globalThis.IT || {});
