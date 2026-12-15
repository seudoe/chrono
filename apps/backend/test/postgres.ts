/** A throwaway Postgres engine (PGlite) behind a socket, for running the server's tests on Postgres. */
import { createServer } from 'node:net';

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => {
        resolve(port);
      });
    });
  });

export async function startPostgres(): Promise<{ url: string; stop(): Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { PGLiteSocketServer } = await import('@electric-sql/pglite-socket');
  const port = await freePort();
  const engine = await PGlite.create();
  const socket = new PGLiteSocketServer({
    db: engine,
    port,
    host: '127.0.0.1',
    maxConnections: 32,
  });
  await socket.start();
  return {
    url: `postgres://postgres:postgres@127.0.0.1:${String(port)}/postgres`,
    async stop() {
      await socket.stop();
      await engine.close();
    },
  };
}
