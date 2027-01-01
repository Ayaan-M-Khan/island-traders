/* cardArt.js: the small original pictures on development cards, and the dice.
 *
 * IT.CardArt.card('scout') and IT.CardArt.die(5) each return one complete SVG as a string.
 * A card picture is a scene with its emblem inside 96 x 48. The backdrop runs on past that on
 * every side, so a frame of any shape is filled and never cuts the emblem.
 */
(function (IT) {
  'use strict';

  const ink = '#213c3d';
  const edge = `stroke="${ink}" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"`;
  const backdrop = fill => `<path d="M-60-40h216v128H-60z" fill="${fill}"/>`;
  const times = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');

  /* A four-pointed glint, and one ear of grain growing upwards from x, y. */
  const glint = (x, y, r, fill) => `<path d="M${x} ${y - r}l${r * .28} ${r * .72} ${r * .72} ${r * .28}-${r * .72} ${r * .28}-${r * .28} ${r * .72}-${r * .28}-${r * .72}-${r * .72}-${r * .28} ${r * .72}-${r * .28}z" fill="${fill}"/>`;
  const ear = (x, y, turn) => `<g transform="translate(${x} ${y}) rotate(${turn})">
    <ellipse cy="-7.6" rx="1.7" ry="3"/>
    <ellipse cx="-2.3" cy="-3.8" rx="1.6" ry="2.9" transform="rotate(-24 -2.3 -3.8)"/><ellipse cx="2.3" cy="-3.8" rx="1.6" ry="2.9" transform="rotate(24 2.3 -3.8)"/>
    <ellipse cx="-2.3" cy=".6" rx="1.6" ry="2.9" transform="rotate(-24 -2.3 .6)"/><ellipse cx="2.3" cy=".6" rx="1.6" ry="2.9" transform="rotate(24 2.3 .6)"/></g>`;

  /* Sun rays spreading from x, y. */
  const ray = (x, y, deg) => (x + 150 * Math.cos(deg * Math.PI / 180)).toFixed(1) + ' ' + (y + 150 * Math.sin(deg * Math.PI / 180)).toFixed(1);
  const rays = (x, y) => times(12, i => `<path d="M${x} ${y}L${ray(x, y, i * 30 + 7)} ${ray(x, y, i * 30 + 22)}z"/>`);

  /* A string of flags from the left edge to the stall. */
  const bunting = `<path d="M-44 3c14 7 30 7 44 1 8 4.5 16 5 23 3" fill="none" stroke="${ink}" stroke-width=".9"/>
    <path d="M3 5.9l5.5 1.9-3.8 4zM-30 7.7l5.800.6-3.2 4.7z" fill="#e5b85f"/><path d="M11 8.3l5.8.2-3 4.7zM-18 8.1l5.7-.9-2.2 5.2z" fill="#7a5e84"/>`;

  const SCENES = {
    /* A brass spyglass trained on a far shore. */
    scout: `
      ${backdrop('#b4e0ea')}
      <circle cx="79" cy="11" r="6" fill="#fff3c9"/>
      <path d="M4 12c2-3 6-3 7.5-.5 3-1.5 6 0 6 2.5H3c-1 0-1-1.5 1-2z" fill="#fff" opacity=".8"/>
      <path d="M-60 31h216v57H-60z" fill="#3f93b3"/><path d="M-60 40h216v48H-60z" fill="#33809f"/>
      <path d="M64 31c3-5 7-8 12-8s10 4 13 8z" fill="#5b9a56"/><path d="M62 31h29c-4 2-25 2-29 0z" fill="#f5e9c8"/>
      <path d="M5 36h10M16 43h11M72 37h11M82 43h9M58 45h8M-22 37h12M-12 44h10M104 36h10M112 43h12" fill="none" stroke="#c5e8f0" stroke-width="1.3" stroke-linecap="round" opacity=".75"/>
      <g transform="rotate(-25 46 26)" ${edge}>
        <rect x="17.5" y="21.8" width="5" height="8.4" rx="1.5" fill="#4b3a33"/>
        <rect x="22" y="22.4" width="13" height="7.2" fill="#e5b85f"/>
        <rect x="34" y="20.8" width="3.6" height="10.4" rx="1.2" fill="#f6dc9a"/>
        <rect x="37.6" y="21.4" width="13" height="9.2" fill="#d39c3c"/>
        <rect x="49.5" y="19.6" width="3.8" height="12.8" rx="1.2" fill="#f6dc9a"/>
        <rect x="53.3" y="20.2" width="15" height="11.6" fill="#9a5636"/>
        <rect x="67.3" y="17.8" width="5" height="16.4" rx="1.7" fill="#f6dc9a"/>
        <ellipse cx="72.6" cy="26" rx="2" ry="6.8" fill="#e2f6fa"/>
        <path d="M23.5 24.3h10M39 23.4h10M54.8 22.4h11" fill="none" stroke="#fff" stroke-width="1.3" opacity=".6"/>
        <path d="M57.5 20.5v11M63.5 20.5v11" stroke-opacity=".4" stroke-width="1"/>
      </g>`,

    /* A hammer driving a nail into fresh planks. */
    builder: `
      ${backdrop('#f2c592')}
      <path d="M-60 36c24 3 42 2 60-1 18-5 32-4 48-2s32 1 48-3c20-3 40-3 60-1v59H-60z" fill="#dd9f63"/>
      <g ${edge}>
        <g transform="rotate(4 48 41)"><rect x="12" y="37.5" width="72" height="7.5" rx="1.2" fill="#c58a50"/><path d="M19 41.3h20M52 41.8h24" stroke="#8a5a36" stroke-width="1"/></g>
        <path d="M37.6 27v5" stroke-width="2"/>
        <g transform="rotate(-5 48 34)"><rect x="16" y="30.5" width="64" height="8" rx="1.2" fill="#edcb97"/><path d="M45 33.3h20M41 36h17" stroke="#b98950" stroke-width="1"/>
          <circle cx="21.5" cy="34.5" r="1.5" fill="#8d8f9b"/><circle cx="74.5" cy="34.5" r="1.5" fill="#8d8f9b"/></g>
        <g transform="translate(36 15.5) rotate(-106)">
          <rect x="-2.6" y="3" width="5.2" height="37" rx="2.3" fill="#9a5636"/><path d="M-1 9v26" stroke="#fff" stroke-opacity=".4"/>
          <path d="M6.5-3.8c4-.4 6.6 1 8.3 4.4-3.1-.6-5.6-.2-8.3 1.3z" fill="#8d8f9b"/>
          <rect x="-7" y="-4.7" width="14" height="9.4" rx="1.6" fill="#a9acb8"/>
          <rect x="-11.8" y="-6.2" width="5.6" height="12.4" rx="1.7" fill="#d3d6de"/><path d="M4.8-2.5H-5" stroke="#fff" stroke-opacity=".7"/>
        </g>
      </g>
      <path d="M26 27.5l-5-1.5M27.5 22l-4-3.5M49.5 27.5l5-1.5M49 21.5l3.5-3" stroke="#b5532f" stroke-width="1.7" stroke-linecap="round"/>`,

    /* A sheaf bursting with grain. */
    surge: `
      ${backdrop('#fbedc2')}
      <g fill="#f1cf7c">${rays(48, 33)}</g>
      <g transform="translate(48 26) scale(.92) translate(-48 -24.5)">
        <path d="M31 17c6 5 13 11 16.5 18M39.5 12c3 7 6.5 14 8 22M48 10v24M56.5 12c-3 7-6.5 14-8 22M65 17c-6 5-13 11-16.5 18M48 34c-1.5 4-4 8-7.5 12M48 34v12M48 34c1.5 4 4 8 7.5 12M44.5 37c-2 3-5 6-8.5 8M51.5 37c2 3 5 6 8.5 8" fill="none" stroke="#9a6a1e" stroke-width="1.7" stroke-linecap="round"/>
        <g fill="#e3a536" stroke="#8c5a18" stroke-width=".9">${ear(29.5, 16, -52)}${ear(38.5, 12, -24)}${ear(57.5, 12, 24)}${ear(66.5, 16, 52)}${ear(48, 12, 0)}</g>
        <path d="M42.5 32.5c3.5 1.8 7.5 1.8 11 0l.7 4.2c-4 1.8-8.4 1.8-12.4 0z" fill="#b84a3c" ${edge}/>
      </g>
      ${glint(16, 13, 5, '#fff')}${glint(81, 12, 4.5, '#fff')}${glint(76, 31, 3.5, '#fff')}${glint(19, 33, 3.5, '#fff')}`,

    /* A shield in front of home, with raiders kept outside. */
    guard: `
      ${backdrop('#8d7399')}
      <circle cx="74" cy="10" r="5" fill="#f6e7c0"/><circle cx="76.5" cy="8.8" r="4.3" fill="#8d7399"/>
      <path d="M-60 36c24 0 44-1 60-3 14-5 26-6 48-6s34 1 48 6c16 2 36 3 60 3v52H-60z" fill="#6a5376"/>
      ${[3, 67.5].map(x => `<g transform="translate(${x} 15) scale(1.06)">
        <path d="M12 2.2c4.6 0 7.4 3.5 7.4 8.3 0 4.7 1.3 16 2 31H2.6c.7-15 2-26.3 2-31 0-4.8 2.8-8.3 7.4-8.3z" fill="#34323f" stroke="#1c1b24" stroke-width="1"/>
        <path d="M7.2 11.6c0-3.2 1.9-5.3 4.8-5.3s4.8 2.1 4.8 5.3c-1.3 1.7-2.9 2.5-4.8 2.5s-3.5-.8-4.8-2.5z" fill="#14131b"/>
        <path d="M8.7 10.3l2.4 1.1-1.900.9zM15.3 10.3l-2.4 1.1 1.900.9z" fill="#ffc94d"/></g>`).join('')}
      <path d="M48 3.5l17.5 5.3v13.7c0 10.5-6.8 18-17.5 22-10.7-4-17.5-11.5-17.5-22V8.8z" fill="#e5b85f" ${edge}/>
      <path d="M48 7.6l13.7 4.1v11c0 8.3-5.2 14.2-13.7 17.5-8.5-3.3-13.7-9.2-13.7-17.5v-11z" fill="#3f8277"/>
      <path d="M48 7.6l13.7 4.1v11c0 8.3-5.2 14.2-13.7 17.5z" fill="#2c615a"/>
      <path d="M38 23.5L48 14.5l10 9h-2.8V32H40.8v-8.5z" fill="#fffdf7" ${edge}/><path d="M46 32v-4.3a2 2 0 0 1 4 0V32z" fill="${ink}"/>`,

    /* A striped stall with its counter full. */
    marketday: `
      ${backdrop('#cdeade')}
      <path d="M-60 38h216v50H-60z" fill="#ecd29a"/>
      ${bunting}<g transform="translate(96) scale(-1 1)">${bunting}</g>
      <path d="M26.5 17h43v22h-43z" fill="#315e68"/>
      <g ${edge}>
        <path d="M24.5 17h3.4v27h-3.4zM68.1 17h3.4v27h-3.4z" fill="#a06c42"/>
        <g fill="#d98b3f"><circle cx="33" cy="28.5" r="3.1"/><circle cx="38.6" cy="28.5" r="3.1"/><circle cx="35.8" cy="24.4" r="3.1"/></g>
        <path d="M45 31.5c-1.5-2-1.5-5.5 1.2-7v-1.8h4.6v1.8c2.7 1.5 2.7 5 1.2 7z" fill="#cb7344"/>
        <g fill="#7dbb76"><circle cx="58" cy="28.5" r="3.1"/><circle cx="63.6" cy="28.5" r="3.1"/><circle cx="60.8" cy="24.4" r="3.1"/></g>
        <path d="M21 31h54v3.6H21z" fill="#edcb97"/><path d="M23.5 34.6h49V45h-49z" fill="#b97a48"/>
        <path d="M33 35v9.5M43 35v9.5M53 35v9.5M63 35v9.5" stroke-opacity=".4" stroke-width="1"/>
        ${times(6, i => { const t = 25 + i * 7.667, b = 19 + i * 9.667; return `<path d="M${t.toFixed(2)} 5.5h7.667L${(b + 9.667).toFixed(2)} 16a4.83 4.4 0 0 1-9.667 0z" fill="${i % 2 ? '#fffdf7' : '#c4523f'}"/>`; })}
      </g>`,

    /* An open chest, glowing in the dark. */
    cache: `
      ${backdrop('#1f454b')}
      <circle cx="48" cy="21" r="33" fill="#e5b85f" opacity=".13"/><circle cx="48" cy="21" r="23" fill="#e5b85f" opacity=".18"/><circle cx="48" cy="20" r="14" fill="#f6dc9a" opacity=".3"/>
      <path d="M-60 43c24 0 44 0 60-3 14-4 30-4.5 48-4.5s34 .5 48 4.5c16 3 36 3 60 3v45H-60z" fill="#c9a86c"/><path d="M-60 47c24 0 44-1 60-2.5 16-3 30-3 48-3s32 0 48 3c16 1.5 36 2.5 60 2.5v41H-60z" fill="#b08e54"/>
      <g ${edge}>
        <path d="M31.5 23L34 9.5C34.5 6.5 36.5 5 39 5h18c2.5 0 4.5 1.5 5 4.5L64.5 23z" fill="#7d4a2c"/>
        <path d="M35.5 21.5l2-11.5h21l2 11.5z" fill="#47291a"/>
        <path d="M33.5 24.5c2-5 7-8 14.5-8s12.5 3 14.5 8z" fill="#e5b85f"/>
        <g fill="#f8e3ad" stroke="#9a6a1e" stroke-width=".9"><circle cx="41" cy="21" r="2.6"/><circle cx="48" cy="18.7" r="2.8"/><circle cx="55" cy="21.2" r="2.6"/><circle cx="45" cy="23" r="2.4"/><circle cx="51.5" cy="22.9" r="2.4"/></g>
        <rect x="29.5" y="24" width="37" height="18" rx="2" fill="#a5643a"/>
        <path d="M30 30.5h36M30 36.5h36" stroke-opacity=".35" stroke-width="1"/>
        <path d="M34.5 24h4.6v18h-4.6zM56.9 24h4.6v18h-4.6z" fill="#e5b85f"/>
        <rect x="28.6" y="23.4" width="38.8" height="4" rx="1.5" fill="#f0c667"/>
        <rect x="43.7" y="25" width="8.6" height="9.5" rx="2" fill="#f6dc9a"/>
      </g>
      <path d="M48 27.5a1.6 1.6 0 0 1 .8 3l.5 2h-2.6l.5-2a1.6 1.6 0 0 1 .8-3z" fill="${ink}"/>
      ${glint(22, 13, 4.5, '#fff3c9')}${glint(75, 11, 5, '#fff3c9')}${glint(69, 21, 2.6, '#fff3c9')}${glint(28, 23, 2.6, '#fff3c9')}`
  };

  const card = type => `<svg class="card-art" viewBox="0 0 96 48" aria-hidden="true" focusable="false">${SCENES[type] || ''}</svg>`;

  /* ---- Dice: ivory, soft edges, drilled pips. A single pip is larger and red. ---- */

  const SPOTS = {
    1: [[24, 23]],
    2: [[14, 13], [34, 33]],
    3: [[13.5, 12.5], [24, 23], [34.5, 33.5]],
    4: [[14, 13], [34, 13], [14, 33], [34, 33]],
    5: [[13.5, 12.5], [34.5, 12.5], [24, 23], [13.5, 33.5], [34.5, 33.5]],
    6: [[14, 11.8], [34, 11.8], [14, 23], [34, 23], [14, 34.2], [34, 34.2]]
  };

  function die(n) {
    const r = n === 1 ? 6.4 : 4.3, fill = n === 1 ? '#b84a3c' : ink;
    return `<svg class="die" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect x="1.5" y="3" width="45" height="44" rx="11.5" fill="#b9a273"/>
      <rect x="1.5" y="1" width="45" height="43.5" rx="11.5" fill="#f2e6c9"/>
      <rect x="3.8" y="2.4" width="40.4" height="39.4" rx="9.5" fill="#fffaea"/>
      <path d="M44.2 21v11.3a9.5 9.5 0 0 1-9.5 9.5H17C30 39.5 40 33 44.2 21z" fill="#f4e9cf"/>
      ${(SPOTS[n] || []).map(([x, y]) => `<circle cx="${x}" cy="${y + .9}" r="${r + .5}" fill="#fff"/><circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/><path d="M${x - r * .62} ${y - r * .3}a${r * .7} ${r * .7} 0 0 1 ${r * 1.24} 0" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="1.1" stroke-linecap="round"/>`).join('')}
    </svg>`;
  }

  IT.CardArt = { card, die };
})(globalThis.IT = globalThis.IT || {});
