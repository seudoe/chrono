/**
 * One hidden, sandboxed frame per running extension. The frame has no origin and no network; the
 * app holds one end of the port to it, and that port is who the caller is.
 */
import type { HostLike } from '@kalends/app/extensions/supervisor';

export interface FrameRequest {
  readonly id: string;
  /** The worker bundle, or undefined when the package is gone. */
  readonly code: () => Promise<string | undefined>;
  readonly pingEveryMs: number;
}

export function hostFrame(request: FrameRequest, parent: HTMLElement): HostLike {
  const frame = Object.assign(document.createElement('iframe'), {
    hidden: true,
    title: request.id,
  });
  frame.setAttribute('sandbox', 'allow-scripts');
  const channel = new MessageChannel();
  const closers: ((reason: 'closed' | 'crashed') => void)[] = [];
  let finished = false;
  const finish = (reason: 'closed' | 'crashed'): void => {
    if (finished) return;
    finished = true;
    channel.port1.close();
    // Removing the frame ends its worker, even one stuck in a loop.
    frame.remove();
    for (const close of closers) close(reason);
  };
  frame.addEventListener(
    'load',
    () => {
      void request.code().then(
        (code) => {
          if (code === undefined) finish('crashed');
          else {
            const { id, pingEveryMs } = request;
            frame.contentWindow?.postMessage(
              { type: 'kalends-ext-port', id, code, pingEveryMs },
              '*',
              [channel.port2],
            );
          }
        },
        () => {
          finish('crashed');
        },
      );
    },
    { once: true },
  );
  frame.src = '/ext-host.html';
  parent.append(frame);
  return {
    pid: () => 0,
    post: (message) => {
      if (!finished) channel.port1.postMessage(message);
    },
    onMessage: (cb) => {
      channel.port1.onmessage = (e) => {
        cb(e.data);
      };
    },
    onClosed: (cb) => {
      closers.push(cb);
    },
    destroy: () => {
      finish('closed');
    },
  };
}
