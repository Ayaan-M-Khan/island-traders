/* ports.js: where ships trade. Ports and shipwrecks on the shore of an island.
 *
 * board.js calls place() at the end of generate(), with the same random stream, so the same seed
 * always gives the same shore.
 */
(function (IT) {
  'use strict';

  /* `tiles` is the finished land and `topo` its geometry. Both lists are described in board.js. */
  function place(topo, tiles, settings, rng) {
    return { ports: [], wrecks: [] };
  }

  IT.Ports = { place };
})(globalThis.IT = globalThis.IT || {});
