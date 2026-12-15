/** The page's side of the data worker. */
import type { ChangeBatchDto } from '@kalends/app/ipc/contract';
import type { IpcResult } from '@kalends/app/ipc/define';
import type { FromWorker, ToWorker } from './protocol.js';

export interface WorkerLike {
  postMessage(message: ToWorker): void;
  onmessage: ((e: { data: FromWorker }) => void) | null;
}

export interface DataClient {
  start(zone: string): Promise<void>;
  call(channel: string, params: unknown): Promise<IpcResult<unknown>>;
}

export function dataClient(
  worker: WorkerLike,
  onChange: (batch: ChangeBatchDto) => void,
): DataClient {
  const waiting = new Map<number, (result: IpcResult<unknown>) => void>();
  let next = 0;
  let started: { resolve: () => void; reject: (e: Error) => void } | undefined;

  worker.onmessage = ({ data }) => {
    if (data.type === 'ready') started?.resolve();
    else if (data.type === 'fatal') started?.reject(new Error(data.message));
    else if (data.type === 'change') onChange(data.batch);
    else {
      waiting.get(data.id)?.(data.result);
      waiting.delete(data.id);
    }
  };

  return {
    start: (zone) =>
      new Promise<void>((resolve, reject) => {
        started = { resolve, reject };
        worker.postMessage({ type: 'init', zone });
      }),
    call: (channel, params) =>
      new Promise((resolve) => {
        const id = ++next;
        waiting.set(id, resolve);
        worker.postMessage({ type: 'call', id, channel, params });
      }),
  };
}
