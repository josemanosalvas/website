// Fonts finish decoding at different times and underlines wait for none, so the page is hidden until all are ready. The class is added here, so without JavaScript nothing is hidden.
const root = document.documentElement;
root.classList.add('fonts-pending');
// main.js rebuilds the heading when pageReady resolves, unless a visibilitychange starts the opening first.
window.pageReady = new Promise((ready) => {
  const show = () => { root.classList.remove('fonts-pending'); ready(); };
  // FONTS is not declared anywhere: tools/build.py writes it in, one string for each font it embeds.
  Promise.all(FONTS.map((f) => document.fonts.load(f)))
    .finally(show);
  setTimeout(show, 3000);   // a font that never decodes must not keep the page hidden
});
