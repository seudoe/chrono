/** The two Node globals the data rules use. Installed before they load. */

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

function from(value: string | Uint8Array, encoding?: 'base64'): Uint8Array {
  const data =
    typeof value !== 'string'
      ? new Uint8Array(value)
      : encoding === 'base64'
        ? Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
        : bytes(value);
  return Object.assign(data, {
    toString: (as?: string): string =>
      as === 'base64'
        ? btoa(Array.from(data, (b) => String.fromCharCode(b)).join(''))
        : new TextDecoder().decode(data),
  });
}

export function installGlobals(target: object = globalThis): void {
  const g = target as { Buffer?: unknown; process?: unknown };
  g.Buffer ??= { from, byteLength: (text: string) => bytes(text).length };
  g.process ??= {
    env: {},
    stderr: {
      write: (message: string): void => {
        // eslint-disable-next-line no-console -- the worker's only place to report a skipped record
        console.warn(message);
      },
    },
  };
}
