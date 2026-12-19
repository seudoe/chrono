/** One bundle for every window; the capture windows load only their own part of it. */
const el = document.getElementById('root');
if (el === null) throw new Error('missing #root');
if (window.synqroyCapture === undefined) {
  void import('@synqroy/app/ui').then((m) => {
    m.start(el);
  });
} else {
  void import('@synqroy/app/ui/capture').then((m) => m.start(el));
}
export {};
