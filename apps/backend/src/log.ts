/** Plain lines to the server's window. Never pass request bodies, tokens or prompts here. */
export function log(...parts: readonly unknown[]): void {
  process.stdout.write(
    `${parts.map((p) => (p instanceof Error ? (p.stack ?? p.message) : String(p))).join(' ')}\n`,
  );
}
