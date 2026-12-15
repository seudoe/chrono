/** Messages between the page and its data worker. */
import type { ChangeBatchDto } from '@kalends/app/ipc/contract';
import type { IpcResult } from '@kalends/app/ipc/define';

export type ToWorker =
  | { readonly type: 'init'; readonly zone: string }
  | {
      readonly type: 'call';
      readonly id: number;
      readonly channel: string;
      readonly params: unknown;
    };

export type FromWorker =
  | { readonly type: 'ready' }
  | { readonly type: 'fatal'; readonly message: string }
  | { readonly type: 'change'; readonly batch: ChangeBatchDto }
  | { readonly type: 'result'; readonly id: number; readonly result: IpcResult<unknown> };
