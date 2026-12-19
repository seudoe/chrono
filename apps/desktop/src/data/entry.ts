/** `utilityProcess` entry: the data service behind a message port to main (prompt 04 §2). */
import type { MessageEvent } from 'electron';
import { buildHandlers, type Handler } from '@synqroy/app/data/handlers';
import { handleCall } from '@synqroy/app/data/rpc';
import { DataService } from '@synqroy/app/data/service';

interface InitMessage {
  readonly type: 'init';
  readonly dir: string;
  readonly appVersion: string;
  readonly platform: string;
  readonly systemZone: string;
  readonly safeMode: boolean;
}
interface CallMessage {
  readonly type: 'call';
  readonly id: number;
  readonly channel: string;
  readonly params: unknown;
}
type Incoming = InitMessage | CallMessage | { readonly type: 'shutdown' };

const port = process.parentPort;
let svc: DataService | undefined;
let handlers: Record<string, Handler> = {};

const send = (msg: unknown): void => {
  port.postMessage(msg);
};

port.on('message', (e: MessageEvent) => {
  const msg = e.data as Incoming;
  if (msg.type === 'init') {
    try {
      svc = new DataService({
        dir: msg.dir,
        appVersion: msg.appVersion,
        platform: msg.platform,
        systemZone: msg.systemZone,
        safeMode: msg.safeMode,
        onChange: (batch) => {
          send({ type: 'change', batch });
        },
      });
      handlers = buildHandlers(svc);
      send({ type: 'ready' });
    } catch (error) {
      send({
        type: 'fatal',
        message: error instanceof Error ? error.message : 'Could not open the database.',
      });
    }
  } else if (msg.type === 'call') {
    const result = handleCall(handlers, msg.channel, msg.params, (m, x) => {
      process.stderr.write(`${m} ${x instanceof Error ? x.message : 'error'}
`);
    });
    send({ type: 'result', id: msg.id, result });
  } else {
    svc?.close();
    process.exit(0);
  }
});
