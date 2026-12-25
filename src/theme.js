// Restore the visitor's choice before the first paint. Some browsers deny storage on file: URLs.
try {
  const theme = localStorage.getItem('theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.style.colorScheme = theme;
} catch {}
// Decode the three embedded faces before the first layout sizes the links.
document.fonts.forEach(face => face.load().catch(() => {}));
