/* global document, matchMedia -- the other browser globals are already known to the linter */
/* Runs before the page is drawn, so a chosen theme never flashes. */
(() => {
  const root = document.documentElement;
  const saved = () => {
    try {
      return localStorage.getItem('synqroy.theme');
    } catch {
      return null;
    }
  };
  const chosen = saved();
  if (chosen === 'light' || chosen === 'dark') root.dataset.theme = chosen;

  const agent = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(agent)
    ? 'ios'
    : /Android/.test(agent)
      ? 'android'
      : /Windows/.test(agent)
        ? 'windows'
        : /Mac OS X/.test(agent)
          ? 'mac'
          : /Linux/.test(agent)
            ? 'linux'
            : '';
  if (os) root.dataset.os = os;

  document.addEventListener('click', (event) => {
    if (!event.target.closest('[data-theme-toggle]')) return;
    const light =
      root.dataset.theme === 'light' ||
      (!root.dataset.theme && matchMedia('(prefers-color-scheme: light)').matches);
    root.dataset.theme = light ? 'dark' : 'light';
    try {
      localStorage.setItem('synqroy.theme', root.dataset.theme);
    } catch {
      /* A browser that blocks storage keeps the choice for this page only. */
    }
  });
})();
