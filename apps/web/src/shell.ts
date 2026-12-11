/** Files and links, the way a browser does them. */
import type { Handle } from './bridge.js';

export function saveFile(name: string, content: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([content]));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
  return Promise.resolve(true);
}

function pickFile(extensions: readonly string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), {
      type: 'file',
      accept: extensions.map((e) => `.${e}`).join(','),
    });
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file === undefined) resolve(null);
      else void file.text().then(resolve);
    });
    input.addEventListener('cancel', () => {
      resolve(null);
    });
    input.click();
  });
}

export const shell: Handle = async (channel, params) => {
  const p = params as { url: string; defaultName: string; content: string; extensions: string[] };
  if (channel === 'shell.openExternal') {
    if (!/^https?:\/\//i.test(p.url)) {
      return {
        ok: false,
        error: { code: 'VALIDATION_FAILED', message: 'Only http and https links can be opened.' },
      };
    }
    window.open(p.url, '_blank', 'noopener,noreferrer');
    return { ok: true, value: {} };
  }
  if (channel === 'shell.saveTextFile') {
    return { ok: true, value: { saved: await saveFile(p.defaultName, p.content) } };
  }
  return { ok: true, value: { content: await pickFile(p.extensions) } };
};
