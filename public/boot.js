/*
 * Runs before the first paint, and does one thing: says whether this launch
 * is headed for Now. index.css uses the answer to put the lake on screen
 * while the app's own script is still arriving. Tower's old address is one of
 * them: it opens the commitments over the lake (src/lib/routes.ts).
 *
 * A file rather than an inline script because the Content-Security-Policy
 * allows scripts from this origin and nothing inline. No storage, no network,
 * nothing remembered.
 */
(function () {
  var hash = window.location.hash;
  var plain = hash === '' || hash === '#' || hash.indexOf('view=now') !== -1 || hash.indexOf('view=tower') !== -1;
  document.documentElement.setAttribute('data-boot', plain ? 'now' : 'view');
})();
