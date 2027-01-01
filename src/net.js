/* net.js: carries messages between the browsers of one online room. (Placeholder, see room.js.) */
(function (IT) {
  'use strict';
  const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  IT.Net = {
    makeCode: () => Array.from(crypto.getRandomValues(new Uint8Array(5)), n => LETTERS[n % LETTERS.length]).join(''),
    cleanCode: text => { const c = String(text).toUpperCase().replace(/[^A-Z0-9]/g, ''); return c.length === 5 && [...c].every(x => LETTERS.includes(x)) ? c : ''; },
    host: ({ onStatus }) => { setTimeout(() => onStatus('failed', 'Online rooms are not ready yet.')); return { send() {}, drop() {}, close() {} }; },
    join: ({ onStatus }) => { setTimeout(() => onStatus('failed', 'Online rooms are not ready yet.')); return { send() {}, close() {} }; }
  };
})(globalThis.IT = globalThis.IT || {});
