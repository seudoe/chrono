/** Files and links, the way a browser does them. */
import type { Handle } from './bridge.js';

export function saveFile(name: string, content: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([content]));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
  return Promise.resolve(true);
}

export function openLink(url: string): void {
  if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer');
}

function chooseFile(extensions: readonly string[]): Promise<File | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), {
      type: 'file',
      accept: extensions.map((e) => `.${e}`).join(','),
    });
    input.addEventListener('change', () => {
      resolve(input.files?.[0] ?? null);
    });
    input.addEventListener('cancel', () => {
      resolve(null);
    });
    input.click();
  });
}

export async function pickPackageFile(): Promise<{
  size: number;
  bytes: () => Promise<Uint8Array>;
} | null> {
  const file = await chooseFile(['chx', 'zip', 'kalendsext']);
  return file === null
    ? null
    : { size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) };
}

function pickFile(extensions: readonly string[]): Promise<string | null> {
  return chooseFile(extensions).then((file) => (file === null ? null : file.text()));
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
    openLink(p.url);
    return { ok: true, value: {} };
  }
  if (channel === 'shell.saveTextFile') {
    return { ok: true, value: { saved: await saveFile(p.defaultName, p.content) } };
  }
  return { ok: true, value: { content: await pickFile(p.extensions) } };
};
