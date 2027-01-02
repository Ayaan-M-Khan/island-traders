/* icons.js: the small original pictures used in buttons, cards and costs.
 *
 * Each icon is drawn on a 24 x 24 grid and stored once as an SVG <symbol>. The page shows
 * one with IT.Icons.svg('timber'). Player pieces are tinted through the CSS variable --pc.
 */
(function (IT) {
  'use strict';

  const line = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

  const ICONS = {
    /* ---- Resources ---- */
    timber: `
      <path d="M5.5 11.5h12a3.6 3.6 0 0 1 0 7.2h-12z" fill="#8a5a36"/>
      <path d="M8 14h8M9 16.4h6" stroke="#6b4327" stroke-width="1.2" stroke-linecap="round"/>
      <ellipse cx="5.6" cy="15.1" rx="2.9" ry="3.6" fill="#e9c48d" stroke="#6b4327" stroke-width="1.1"/>
      <ellipse cx="5.6" cy="15.1" rx="1.2" ry="1.6" fill="none" stroke="#a8733f" stroke-width="1"/>
      <path d="M9.5 4.6h9a3.3 3.3 0 0 1 0 6.6h-9z" fill="#a06c42"/>
      <path d="M12 6.8h6M13 9h4.5" stroke="#7a4d2d" stroke-width="1.1" stroke-linecap="round"/>
      <ellipse cx="9.6" cy="7.9" rx="2.6" ry="3.3" fill="#f1d3a2" stroke="#6b4327" stroke-width="1.1"/>
      <ellipse cx="9.6" cy="7.9" rx="1" ry="1.4" fill="none" stroke="#a8733f" stroke-width="1"/>
      <path d="M17 4.6c.4-2 2-3 4-2.8-.2 2-1.700 3.100-4 2.800z" fill="#5b9a56"/>`,
    grain: `
      <path d="M12 22V8M7.600 21.500C8.500 17 8 13 6.200 9.500M16.400 21.500c-.9-4.500-.4-8.500 1.400-12" fill="none" stroke="#a87524" stroke-width="1.400" stroke-linecap="round"/>
      <g fill="#e9b84d" stroke="#a87524" stroke-width=".7">
        <ellipse cx="12" cy="3.800" rx="1.600" ry="2.500"/>
        <ellipse cx="9.900" cy="7" rx="1.400" ry="2.300" transform="rotate(-28 9.900 7)"/><ellipse cx="14.100" cy="7" rx="1.400" ry="2.300" transform="rotate(28 14.100 7)"/>
        <ellipse cx="9.900" cy="10.800" rx="1.400" ry="2.300" transform="rotate(-28 9.900 10.800)"/><ellipse cx="14.100" cy="10.800" rx="1.400" ry="2.300" transform="rotate(28 14.100 10.800)"/>
        <ellipse cx="5" cy="7.400" rx="1.500" ry="2.400" transform="rotate(-24 5 7.400)"/><ellipse cx="3.900" cy="11.200" rx="1.300" ry="2.100" transform="rotate(-50 3.900 11.200)"/><ellipse cx="7.900" cy="12" rx="1.200" ry="2" transform="rotate(16 7.900 12)"/>
        <ellipse cx="19" cy="7.400" rx="1.500" ry="2.400" transform="rotate(24 19 7.400)"/><ellipse cx="20.100" cy="11.200" rx="1.300" ry="2.100" transform="rotate(50 20.100 11.200)"/><ellipse cx="16.100" cy="12" rx="1.200" ry="2" transform="rotate(-16 16.100 12)"/>
      </g>
      <path d="M7.600 16.200c2.800 1.100 6 1.100 8.800 0l.3 2.100c-3 1.200-6.400 1.200-9.400 0z" fill="#b5532f"/>`,
    clay: `
      <path d="M7.800 5.200h8.400c0 1.700-.9 2.400-.9 3.500 2.700 1 4.700 3.200 4.700 6.100 0 3-2 5-3.700 6.200H7.700C6 19.800 4 17.800 4 14.800c0-2.900 2-5.100 4.700-6.100 0-1.100-.9-1.800-.9-3.500z" fill="#cb7344"/>
      <path d="M15.300 8.700c2.700 1 4.700 3.200 4.700 6.100 0 3-2 5-3.700 6.200h-3.500c3.300-2.600 4.400-7.800 2.500-12.300z" fill="#a95730"/>
      <rect x="6.600" y="3" width="10.800" height="2.900" rx="1.400" fill="#e08d5b" stroke="#8d4423" stroke-width=".8"/>
      <path d="M4.300 13.300l2.600-1.700 2.600 1.700 2.600-1.700 2.600 1.700 2.600-1.700 2.400 1.700" fill="none" stroke="#f7dcb9" stroke-width="1.400" stroke-linejoin="round" stroke-linecap="round"/>
      <path d="M5.200 17.200h13.600" stroke="#f7dcb9" stroke-width="1.100" stroke-linecap="round"/>`,
    ore: `
      <path d="M2.500 18.800L5.300 11l5-6.300 6 1.700 5.200 6.800-1.300 6.300-9 1.800z" fill="#8d8f9b"/>
      <path d="M10.300 4.700l6 1.700-3.400 5.100-4.900-.6z" fill="#c9ccd6"/>
      <path d="M8 10.900l4.900.6.300 9.800-10.700-2.500L5.300 11z" fill="#a9acb8"/>
      <path d="M12.900 11.500l3.400-5.100 5.200 6.800-1.300 6.300-7 1.800z" fill="#6e707d"/>
      <path d="M12.900 11.500l8.600 1.700" stroke="#5a5c68" stroke-width=".8"/>
      <path d="M6.200 14.200l1.400-.3M8.300 17l1.600.2M16 14.800l1.700 1.600" stroke="#f0c667" stroke-width="1.500" stroke-linecap="round"/>
      <path d="M18.600 2.200l.6 1.700 1.700.6-1.700.6-.6 1.700-.6-1.700-1.700-.6 1.700-.6z" fill="#fff3c9" stroke="#a98d45" stroke-width=".4"/>`,
    sheep: `
      <path d="M12.1 15H14v5h-1.9zM16.9 15h1.9v5h-1.9z" fill="#4f3d34"/>
      <path d="M9.4 15H12l-.3 6.4h-2zM19 14.5h2.5l-.3 6.9h-2z" fill="#654e42"/>
      <path d="M9.6 20h2.2l-.1 1.4h-2zM19.1 20h2.2l-.1 1.4h-2z" fill="#3f2f28"/>
      <path d="M21 7.9c1.5-.6 2.6.2 2.6 1.5 0 1.2-.8 2-2.1 2z" fill="#e0d3be" stroke="#8a7260" stroke-width=".9" stroke-linejoin="round"/>
      <path d="M6.8 8.8a2.4 2.4 0 0 1 2.8-3.2 2.9 2.9 0 0 1 4.9-1.1 2.7 2.7 0 0 1 4.5 1.4 2.2 2.2 0 0 1 2.4 3 2 2 0 0 1-.4 3.5 2.2 2.2 0 0 1-2.8 2.6 2.5 2.5 0 0 1-4.3 .9 2.6 2.6 0 0 1-4.4-1.2 2.2 2.2 0 0 1-2.6-2.9 1.7 1.7 0 0 1-.1-3z" fill="#e0d3be" stroke="#8a7260" stroke-linejoin="round"/>
      <path d="M7.2 8.4a2 2 0 0 1 2.4-2.6 2.5 2.5 0 0 1 4.3-.9 2.3 2.3 0 0 1 3.9 1.1 1.8 1.8 0 0 1 2 2.5 1.6 1.6 0 0 1-.3 2.8 1.9 1.9 0 0 1-2.5 2.1 2.1 2.1 0 0 1-3.7 .7 2.2 2.2 0 0 1-3.7-.9 1.9 1.9 0 0 1-2.3-2.4 1.4 1.4 0 0 1-.1-2.4z" fill="#fffaf0"/>
      <path d="M12.9 7.6c.8-.9 2.1-.6 2.4.4M16.2 9.9c.8-.9 2.1-.6 2.4.4M12.6 11.6c.7-.8 1.8-.5 2.1.3" fill="none" stroke="#cdbca4" stroke-width=".9" stroke-linecap="round"/>
      <path d="M3.9 8.8C2.3 7.9.6 8.8.2 11c1.5 1 3.4.6 4.4-.9zM8.7 8.8c1.6-.9 3.3 0 3.7 2.2-1.5 1-3.4.6-4.4-.9z" fill="#654e42"/>
      <path d="M1.5 10.2c.4-.7 1.1-1 1.8-.7M11.1 10.2c-.4-.7-1.1-1-1.8-.7" fill="none" stroke="#b88f7c" stroke-width=".8" stroke-linecap="round"/>
      <path d="M2.9 10.3c0-2.3 1.4-3.6 3.4-3.6s3.4 1.3 3.4 3.6c0 3.1-1.1 6.7-3.4 6.7s-3.4-3.6-3.4-6.7z" fill="#654e42"/>
      <path d="M3.7 10.4c0-1.5.6-2.6 1.7-3-.4 2.6-.3 5.7.5 8.6-1.4-.9-2.2-3.3-2.2-5.6z" fill="#846a5a"/>
      <path d="M3.3 6.7a1.6 1.6 0 0 1 1.9-1.9 2.3 2.3 0 0 1 3.8 .9 1.4 1.4 0 0 1-.6 2.2 1.9 1.9 0 0 1-3.2 .5 1.5 1.5 0 0 1-1.9-1.7z" fill="#fffaf0" stroke="#8a7260" stroke-width=".8" stroke-linejoin="round"/>
      <path d="M4 11.5c.4-.9 1.3-.9 1.7 0M6.9 11.5c.4-.9 1.3-.9 1.7 0" fill="none" stroke="#fff6e6" stroke-width=".9" stroke-linecap="round"/>
      <path d="M5.5 15.6c-1.2.2-2.3-.1-3.3-.9" fill="none" stroke="#4f8a4c" stroke-width=".9" stroke-linecap="round"/>
      <path d="M2.7 15.2C1.9 13.9.9 13.7 0 14.3c.4 1.2 1.5 1.5 2.7.9zM3.2 15.3c-1.3.2-1.9 1.1-1.6 2.1 1.2.1 1.9-.8 1.6-2.1z" fill="#6fae58"/>`,

    /* ---- Pieces, tinted with --pc ---- */
    road: `
      <path d="M3.600 18.700L17.800 4.500l3.500 3.500L7.100 22.200z" fill="var(--pc,#8b5a3a)" stroke="#213c3d" stroke-width="1.300" stroke-linejoin="round" transform="translate(-.5 -1.300)"/>
      <path d="M7.200 15.200l2.600 2.600M11 11.400l2.600 2.600M14.800 7.600l2.600 2.600" stroke="#213c3d" stroke-opacity=".55" stroke-width="1.200" stroke-linecap="round"/>`,
    outpost: `
      <path d="M4.500 11.500h15V21h-15z" fill="var(--pc,#b3632a)" stroke="#213c3d" stroke-width="1.300" stroke-linejoin="round"/>
      <path d="M2.300 12L12 3l9.700 9z" fill="var(--pc,#b3632a)" stroke="#213c3d" stroke-width="1.300" stroke-linejoin="round"/>
      <path d="M2.300 12L12 3l9.700 9z" fill="#213c3d" fill-opacity=".18"/>
      <path d="M10 21v-5.200a2 2 0 0 1 4 0V21z" fill="#213c3d"/>`,
    haven: `
      <path d="M10.500 12.500h11V21h-11z" fill="var(--pc,#7b5f85)" stroke="#213c3d" stroke-width="1.300" stroke-linejoin="round"/>
      <path d="M9.800 13l6.200-4.700 6.300 4.700z" fill="var(--pc,#7b5f85)" stroke="#213c3d" stroke-width="1.300" stroke-linejoin="round"/>
      <path d="M3.300 21L4.500 8.300h5L10.800 21z" fill="var(--pc,#7b5f85)" stroke="#213c3d" stroke-width="1.300" stroke-linejoin="round"/>
      <path d="M4.100 12.700h5.800l.3 3.200H3.800z" fill="#fff" fill-opacity=".75"/>
      <path d="M4.600 5.200h4.800v3.100H4.600z" fill="#ffe08a" stroke="#213c3d" stroke-width="1.100"/>
      <path d="M3.800 5.300L7 2l3.200 3.300z" fill="#213c3d"/>
      <path d="M14.600 21v-3.200h2.900V21z" fill="#213c3d"/>`,
    card: `
      <rect x="7.600" y="3.200" width="12" height="16.500" rx="2" fill="#f5e9c8" stroke="#213c3d" stroke-width="1.300" transform="rotate(9 13.600 11.400)"/>
      <rect x="4.300" y="4.200" width="12" height="16.500" rx="2" fill="#fffdf7" stroke="#213c3d" stroke-width="1.300"/>
      <circle cx="10.300" cy="12.400" r="3.900" fill="none" stroke="#b3632a" stroke-width="1.200"/>
      <path d="M10.300 8.900l1.100 2.400 2.500 1.100-2.500 1.100-1.100 2.400-1.100-2.400-2.500-1.100 2.500-1.100z" fill="#b3632a"/>`,
    raider: `
      <path d="M12 2.200c4.600 0 7.400 3.500 7.400 8.300 0 4.700 1.300 7.700 2 11.300H2.600c.7-3.600 2-6.600 2-11.300 0-4.800 2.800-8.300 7.400-8.300z" fill="#34323f" stroke="#fff6dd" stroke-width="1.200"/>
      <path d="M7.200 11.600c0-3.200 1.900-5.300 4.800-5.300s4.800 2.100 4.800 5.300c-1.300 1.700-2.900 2.500-4.800 2.500s-3.500-.8-4.800-2.500z" fill="#14131b"/>
      <path d="M8.700 10.300l2.400 1.100-1.900.9zM15.300 10.300l-2.400 1.100 1.900.9z" fill="#ffc94d"/>
      <path d="M8.300 17.500l3.700 2 3.700-2" fill="none" stroke="#c9544a" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round"/>`,

    /* ---- Actions and status, one colour ---- */
    trade: `<path d="M4 8.500h14M14 4l4.500 4.500L14 13M20 15.500H6M10 11l-4.500 4.500L10 20" ${line}/>`,
    dice: `<rect x="3.500" y="3.500" width="17" height="17" rx="4" ${line}/><g fill="currentColor"><circle cx="8.200" cy="8.200" r="1.500"/><circle cx="15.800" cy="8.200" r="1.500"/><circle cx="12" cy="12" r="1.500"/><circle cx="8.200" cy="15.800" r="1.500"/><circle cx="15.800" cy="15.800" r="1.500"/></g>`,
    endturn: `<path d="M5 12h12M12.500 6.500L18 12l-5.500 5.500M21 5v14" ${line}/>`,
    star: `<path d="M12 2.800l2.800 5.900 6.400.8-4.700 4.500 1.200 6.400L12 17.300l-5.700 3.100 1.200-6.400L2.800 9.500l6.400-.8z" fill="currentColor"/>`,
    link: `<path d="M10 14a4 4 0 0 0 5.700 0l3.200-3.200a4 4 0 0 0-5.700-5.700L12 6.300M14 10a4 4 0 0 0-5.700 0l-3.200 3.200a4 4 0 0 0 5.700 5.700l1.200-1.200" ${line}/>`,
    hand: `<rect x="3.500" y="6.500" width="9" height="13" rx="1.800" transform="rotate(-12 8 13)" ${line}/><rect x="11.500" y="6" width="9" height="13" rx="1.800" transform="rotate(10 16 12.500)" fill="currentColor" stroke="currentColor" stroke-width="2"/>`,
    route: `<path d="M5 19.500c6 0 1.500-7.500 7-7.500s1-7.500 7-7.500" ${line} stroke-dasharray="3.200 3.600"/><circle cx="5" cy="19.500" r="2.200" fill="currentColor"/><circle cx="19" cy="4.500" r="2.200" fill="currentColor"/>`,
    shield: `<path d="M12 2.800l7.500 2.700v5.800c0 4.700-3 8.100-7.500 9.900-4.500-1.800-7.500-5.200-7.500-9.900V5.500z" ${line}/><path d="M8.500 11.800l2.500 2.500 4.500-4.800" ${line}/>`,
    menu: `<path d="M4 6.500h16M4 12h16M4 17.500h16" ${line}/>`,
    plus: `<path d="M12 5v14M5 12h14" ${line}/>`,
    minus: `<path d="M5 12h14" ${line}/>`,
    whole: `<path d="M4 8.5V5.5A1.5 1.5 0 0 1 5.5 4h3M15.500 4h3A1.500 1.500 0 0 1 20 5.500v3M20 15.500v3a1.500 1.500 0 0 1-1.500 1.500h-3M8.500 20h-3A1.500 1.500 0 0 1 4 18.500v-3" ${line}/><path d="M12 8l3.500 2v4L12 16l-3.500-2v-4z" fill="currentColor"/>`,
    restart: `<path d="M4.500 12a7.500 7.500 0 1 0 2.400-5.500M4.500 4v4.500H9" ${line}/>`,
    pause: `<path d="M8.500 5v14M15.500 5v14" ${line} style="stroke-width:3.400"/>`,
    play: `<path d="M7.500 4.800l11.500 7.200-11.500 7.200z" fill="currentColor" stroke="currentColor" stroke-width="1.600" stroke-linejoin="round"/>`,
    rules: `<path d="M12 6.300C9.500 4.600 6.500 4.200 3.500 4.600v13.600c3-.4 6 0 8.500 1.700 2.500-1.700 5.500-2.100 8.500-1.700V4.600c-3-.4-6 0-8.500 1.700zM12 6.300v13.600" ${line}/>`,
    learn: `<path d="M10.500 21V3.500" ${line}/><path d="M5 5.500h11l3 2.700-3 2.800H5zM16.500 13.500H8l-2.700 2.200L8 18h8.500z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`,      // a signpost
    settings: `<path d="M4 7h9M17.500 7H20M4 17h2.500M11 17h9" ${line}/><circle cx="15.200" cy="7" r="2.300" ${line}/><circle cx="8.700" cy="17" r="2.300" ${line}/>`,
    sound: `<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.200 4.200 0 0 1 0 6M18.200 6.300a8 8 0 0 1 0 11.400" ${line}/>`,
    mute: `<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5" ${line}/>`,
    person: `<circle cx="12" cy="8" r="3.800" ${line}/><path d="M4.800 20c.4-4.100 3-6.200 7.200-6.200s6.800 2.100 7.200 6.200" ${line}/>`,
    share: `<path d="M12 15V3.500M7.700 7.800L12 3.500l4.300 4.300M8 11H5.500v9.500h13V11H16" ${line}/>`,
    eye: `<path d="M2.500 12C5 7.700 8.200 5.700 12 5.700s7 2 9.500 6.300c-2.500 4.300-5.700 6.300-9.500 6.300S5 16.300 2.500 12z" ${line}/><circle cx="12" cy="12" r="2.800" ${line}/>`,
    people: `<circle cx="9" cy="8.300" r="3.300" ${line}/><path d="M3 19.500c.3-3.600 2.500-5.500 6-5.500s5.700 1.900 6 5.500M15.500 5.300a3.300 3.300 0 0 1 0 6M17.500 14.300c2.200.7 3.400 2.400 3.600 5.200" ${line}/>`,
    away: `<path d="M20 14.600A8.300 8.300 0 1 1 9.400 4a6.600 6.600 0 0 0 10.600 10.600z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M14.500 4.500h4.500l-4.500 5h4.500" ${line}/>`,
    computer: `<rect x="5" y="8" width="14" height="11" rx="3" ${line}/><path d="M12 8V4.500M2.800 12.500v3M21.200 12.500v3" ${line}/><circle cx="12" cy="3.700" r="1.300" fill="currentColor"/><circle cx="9.300" cy="12.800" r="1.400" fill="currentColor"/><circle cx="14.700" cy="12.800" r="1.400" fill="currentColor"/><path d="M10 16h4" ${line} style="stroke-width:1.600"/>`,
    build: `<path d="M12.600 11.900l-8 8" ${line} style="stroke-width:3"/><path d="M8.300 8.100l4-4 8.200 8.200-4 4z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`,
    log: `<path d="M9.500 6.500H20M9.500 12H20M9.500 17.500h6.500" ${line}/><circle cx="4.800" cy="6.500" r="1.600" fill="currentColor"/><circle cx="4.800" cy="12" r="1.600" fill="currentColor"/><circle cx="4.800" cy="17.500" r="1.600" fill="currentColor"/>`,
    fold: `<path d="M4 4.500h16v15H4zM13.500 4.500v15M7 9.500l2.500 2.500L7 14.500" ${line}/>`,
    close: `<path d="M6 6l12 12M18 6L6 18" ${line}/>`,
    check: `<path d="M4.500 12.500l5 5 10-11" ${line}/>`
  };

  function mount() {
    if (document.getElementById('icon-sprite')) return;
    const holder = document.createElement('div');
    holder.innerHTML = '<svg id="icon-sprite" width="0" height="0" aria-hidden="true" style="position:absolute">' +
      Object.entries(ICONS).map(([id, body]) => `<symbol id="i-${id}" viewBox="0 0 24 24">${body}</symbol>`).join('') + '</svg>';
    document.body.prepend(holder.firstChild);
  }

  /* Markup for one icon. Icons are decoration: the words beside them carry the meaning. */
  const svg = (name, cls) => `<svg class="icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

  IT.Icons = { mount, svg, names: Object.keys(ICONS) };
})(globalThis.IT = globalThis.IT || {});
