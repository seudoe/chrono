/** One bundle for every window; the capture windows load only their own part of it. */
const el = document.getElementById('root');
if (el === null) throw new Error('missing #root');
if (window.kalendsCapture === undefined) {
  void import('@kalends/app/ui').then((m) => {
    m.start(el);
  });
} else {
  void import('@kalends/app/ui/capture').then((m) => m.start(el));
}
export {};
