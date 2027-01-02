/* logo.js: the name of the game as a picture. All of it is drawn here, with no font and no image file.
 *
 *   sign()   a trading boat that is a K: the mast is its stem, and two sails are its arms. It works at 16 pixels
 *   word()   the whole name in letters of our own, beginning with the same K
 *
 * The name as text is IT.NAME. Both pictures are hidden from screen readers, so the name has to stand beside them.
 * index.html (the icon of the browser's tab) and icons/icon.svg have copies of the sign, because they are needed
 * before any script runs. tests/brand.test.js makes sure that they stay the same.
 */
(function (IT) {
  'use strict';

  /* On a grid of 64. Mast, upper sail, lower sail, hull. */
  const SIGN = {
    mast: 'M17 4h8.500v42H17z',
    upper: 'M28 26.500L34 6Q46 9 57 4Q56 21 28 26.500z',
    lower: 'M28 29.500Q52 30 59 46H32z',
    hull: 'M3 44L13 49.500H52L63 45.500Q60 60 46 60H21Q7 60 3 44z'
  };
  const COLOR = { sea: '#2f7f9f', sail: '#fff6dd', hull: '#f0b27a', ink: '#213c3d', clay: '#a9591f' };

  /* On a disc of sea, so that it stands out from any ground. `bare`: only the boat, for the large icons. */
  const boat = ({ mast, upper, lower, hull } = SIGN) => `<path d="${mast}${upper}${lower}" fill="${COLOR.sail}"/><path d="${hull}" fill="${COLOR.hull}"/>`;
  const sign = (look = 'brand-mark') => `<svg class="${look}" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><circle cx="32" cy="32" r="32" fill="${COLOR.sea}"/>` +
    `<g transform="translate(32 32)scale(.74)translate(-33.500 -32.500)">${boat()}</g></svg>`;

  /* ---- The letters. They stand on y = 100, small ones reach up to 48 and tall ones to 18 ------------------------- */

  const FOOT = 'q0 6.500 6 8v3.500';
  /* A stem from `top` down to the line, with a flag at its head and a foot on both sides. */
  const stem = (x, top) => `M${x - 6} 100v-3.500q6-1.500 6-8V${top + 12}q0-4.500-8-4.500v-3.500L${x + 13} ${top}V88.500${FOOT}z`;
  /* The bow of n and h, which springs from a stem at x and comes down in one of its own. */
  const bow = x => `M${x + 13} 60C${x + 18} 51 ${x + 25} 47 ${x + 33} 47C${x + 44} 47 ${x + 49} 54 ${x + 49} 66V88.500${FOOT}H${x + 30}v-3.500q6-1.500 6-8V68` +
    `C${x + 36} 60 ${x + 33} 56.500 ${x + 27} 56.500C${x + 21} 56.500 ${x + 16} 60 ${x + 13} 66z`;
  const a = x => `M${x + 29} 70V63C${x + 29} 56 ${x + 27} 52.500 ${x + 22} 52.500C${x + 18} 52.500 ${x + 16.500} 55 ${x + 16.500} 59C${x + 16.500} 63 ${x + 14} 65.500 ${x + 10} 65.500` +
    `C${x + 6} 65.500 ${x + 4} 63 ${x + 4} 59.500C${x + 4} 52 ${x + 12} 47 ${x + 23} 47C${x + 36} 47 ${x + 42} 53 ${x + 42} 65V88C${x + 42} 92.500 ${x + 43.500} 94.500 ${x + 48} 94.500V98` +
    `C${x + 45} 100.500 ${x + 42} 101.500 ${x + 39} 101.500C${x + 34} 101.500 ${x + 31} 99 ${x + 29.500} 94.500C${x + 26} 99 ${x + 21} 101.500 ${x + 15} 101.500C${x + 7} 101.500 ${x + 1} 96 ${x + 1} 88` +
    `C${x + 1} 76 ${x + 12} 72.500 ${x + 29} 70zM${x + 29} 76C${x + 19} 78 ${x + 14.500} 81 ${x + 14.500} 86.500C${x + 14.500} 91 ${x + 17} 93.500 ${x + 20.500} 93.500C${x + 24} 93.500 ${x + 27} 91.500 ${x + 29} 88.500z`;
  const t = x => `M${x + 13} 33V48.500H${x + 27}V56H${x + 13}V86C${x + 13} 91 ${x + 15} 93.500 ${x + 19} 93.500C${x + 22} 93.500 ${x + 24.500} 92.500 ${x + 27} 91L${x + 28.500} 94.500` +
    `C${x + 24} 99 ${x + 19} 101.500 ${x + 13} 101.500C${x + 5} 101.500 ${x} 97 ${x} 88V56H${x - 8}V52.500C${x - 1} 50.500 ${x + 5} 43 ${x + 8} 33z`;
  const n = x => stem(x, 47) + bow(x), h = x => stem(x, 16) + bow(x);
  /* The K: a mast with a foot, and the two sails. */
  const K = { mast: 'M4 100v-3.500q7-1.500 7-9V30.500q0-7.500-7-9V18H33v3.500q-7 1.500-7 9V87.500q0 7.500 7 9V100z', upper: 'M31 57L42 18Q60 23 77 16Q75 47 31 57z', lower: 'M31 62Q70 63 84 100H40z' };
  const LETTERS = h(94) + a(155) + n(215) + t(282) + a(315) + n(375);

  /* `edge`: a rim round the letters like cut paper, for when they lie on a picture. */
  function word({ look = 'brand-word', edge = false } = {}) {
    const all = K.mast + K.upper + K.lower + LETTERS;
    return `<svg class="${look}" viewBox="${edge ? '-6 6 446 108' : '2 14 430 90'}" aria-hidden="true" focusable="false">${
      edge ? `<path d="${all}" transform="translate(0 6)" fill="${COLOR.ink}" stroke="${COLOR.ink}" stroke-width="11" stroke-linejoin="round" opacity=".2"/><path d="${all}" fill="#fffdf4" stroke="#fffdf4" stroke-width="11" stroke-linejoin="round"/>` : ''
    }<path d="${K.mast}${LETTERS}" fill="${COLOR.ink}"/><path d="${K.upper}" fill="${COLOR.clay}"/><path d="${K.lower}" fill="${COLOR.sea}"/></svg>`;
  }

  IT.Logo = { sign, word, boat, SIGN, COLOR };
})(globalThis.IT = globalThis.IT || {});
