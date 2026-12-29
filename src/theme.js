// Restore the visitor's choice before the first paint. Some browsers deny storage on file: URLs.
try {
  const theme = localStorage.getItem('theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.style.colorScheme = theme;
} catch {}
// Decode the three embedded faces before the first layout sizes the links.
document.fonts.forEach(face => face.load().catch(() => {}));

// Set up the first frame before any text can flash. If the rest of the
// document or the renderer stalls, let the visitor use the page anyway.
if (window.Worker && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const root = document.documentElement;
  root.classList.add('waiting');
  setTimeout(() => root.classList.remove('waiting'), 1500);
}
