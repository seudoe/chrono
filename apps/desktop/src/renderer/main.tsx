/** One bundle for every window; the capture windows load only their own part of it. */
const el = document.getElementById('root');
if (el === null) throw new Error('missing #root');
if (window.chronoCapture === undefined) {
  void import('./appRoot.js').then((m) => {
    m.start(el);
  });
} else {
  void import('./capture/start.js').then((m) => m.start(el));
}
export {};
