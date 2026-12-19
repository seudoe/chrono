/**
 * The desktop serves a view's files from an address of their own. A browser has no such place, so
 * the page and everything it names are put together here as one document with data addresses.
 */

/** Reads a file of the installed package; undefined when there is none. */
export type ReadFile = (path: string) => Promise<Uint8Array | undefined>;

const TYPES: Readonly<Record<string, string>> = {
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

/** Never a real address: a reference that leaves it is not a file of the package. */
const ROOT = 'https://package.invalid/';
const MAX_DEPTH = 4;
const CSS_REFERENCE =
  /@import\s+(?:url\()?\s*(['"]?)([^'")\s;]+)\1\s*\)?|url\(\s*(['"]?)([^'")]+)\3\s*\)/g;

/** The path inside the package that \`reference\`, written in the file \`base\`, points to. */
function inPackage(base: string, reference: string): string | undefined {
  if (reference.startsWith('#')) return undefined;
  try {
    const url = new URL(reference, new URL(base, ROOT));
    return url.href.startsWith(ROOT) ? decodeURIComponent(url.pathname.slice(1)) : undefined;
  } catch {
    return undefined;
  }
}

function dataAddress(type: string, bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${type};base64,${btoa(binary)}`;
}

const script = (code: string): string =>
  dataAddress('text/javascript;charset=utf-8', new TextEncoder().encode(code));

async function styles(css: string, base: string, read: ReadFile, depth: number): Promise<string> {
  const found = [...css.matchAll(CSS_REFERENCE)];
  const replaced = await Promise.all(
    found.map(async (match) => {
      const imported = match[2];
      const reference = imported ?? match[4] ?? '';
      const address = await embed(base, reference, read, depth + 1);
      if (address === undefined) return match[0];
      return imported === undefined ? `url("${address}")` : `@import url("${address}")`;
    }),
  );
  let out = '';
  let end = 0;
  found.forEach((match, i) => {
    out += css.slice(end, match.index) + (replaced[i] ?? '');
    end = match.index + match[0].length;
  });
  return out + css.slice(end);
}

/** A package file as a data address, with what a stylesheet refers to put inside it too. */
async function embed(
  base: string,
  reference: string,
  read: ReadFile,
  depth = 0,
): Promise<string | undefined> {
  const path = inPackage(base, reference);
  if (path === undefined || depth > MAX_DEPTH) return undefined;
  const type = TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];
  if (type === undefined) return undefined;
  const bytes = await read(path);
  if (bytes === undefined) return undefined;
  if (type !== 'text/css') return dataAddress(type, bytes);
  const css = await styles(new TextDecoder().decode(bytes), path, read, depth);
  return dataAddress('text/css;charset=utf-8', new TextEncoder().encode(css));
}

const REFERENCES = [
  ['script[src]', 'src'],
  ['link[rel~="stylesheet"][href]', 'href'],
  ['img[src], source[src], video[src], audio[src], input[type="image"][src]', 'src'],
  ['video[poster]', 'poster'],
] as const;

/**
 * The view at \`entry\` as a document that needs no other file. \`bootstrap\` runs before anything in
 * the page, and the app is told it is ready after everything in it.
 */
export async function viewDocument(
  entry: string,
  read: ReadFile,
  bootstrap: string,
): Promise<string | null> {
  const bytes = await read(entry);
  if (bytes === undefined) return null;
  const page = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'text/html');

  const work: Promise<void>[] = [];
  for (const [selector, attribute] of REFERENCES) {
    for (const element of page.querySelectorAll(selector)) {
      work.push(
        embed(entry, element.getAttribute(attribute) ?? '', read).then((address) => {
          if (address !== undefined) element.setAttribute(attribute, address);
        }),
      );
    }
  }
  for (const element of page.querySelectorAll('style')) {
    work.push(
      styles(element.textContent, entry, read, 0).then((css) => {
        element.textContent = css;
      }),
    );
  }
  await Promise.all(work);

  const first = page.createElement('script');
  first.setAttribute('src', script(bootstrap));
  page.head.prepend(first);
  const last = page.createElement('script');
  last.setAttribute('src', script("parent.postMessage({ type: 'synqroy-view-ready' }, '*');"));
  page.body.append(last);
  return `<!doctype html>${page.documentElement.outerHTML}`;
}
