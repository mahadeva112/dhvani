// Sets the saved theme before the page paints, so a light app never flashes dark.
// Kept in step with components/themeMode.ts (same key, same classes).
try {
  if (localStorage.getItem('dhvani-theme') === 'light') {
    // .dark stays: light-theme.css turns the colours over under .light.
    document.documentElement.classList.add('light');
  }
} catch (e) {
  /* no storage: dark */
}
