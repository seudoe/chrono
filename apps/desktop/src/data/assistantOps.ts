/** The main process's door to the assistant's data (`xhost.ai`, never reachable from the UI). */
import type { WriteRequest } from '@chrono/ai';
import type { IanaZone, InsightKind } from '@chrono/core';
import type { IpcResult } from '../shared/ipc/define.js';
import type { AccessLevel, AiCapabilities } from './assistantAccess.js';
import type { DataService } from './service.js';

interface Args {
  readonly zone: IanaZone;
  readonly name: string;
  readonly args: string;
  readonly requests: readonly WriteRequest[];
  readonly expected?: Readonly<Record<string, number>>;
  readonly groupId: string;
  readonly directoryId: string;
  readonly level: AccessLevel;
  readonly capabilities: AiCapabilities;
  readonly disabled: readonly InsightKind[];
  readonly id: string;
  readonly stamp: string;
}

export function assistantOp(svc: DataService, op: string, raw: unknown): IpcResult<unknown> {
  const a = raw as Args;
  const ai = svc.assistant;
  const value = (v: unknown): IpcResult<unknown> => ({ ok: true, value: v });
  switch (op) {
    case 'context':
      return value(ai.context(a.zone));
    case 'tool':
      return value(ai.tool(a.name, a.args, a.zone));
    case 'preview':
    case 'apply': {
      const r =
        op === 'preview'
          ? ai.preview(a.requests, a.zone)
          : ai.apply(a.requests, a.zone, a.expected);
      return r.ok
        ? value(r.value)
        : { ok: false, error: { code: r.error.code, message: r.error.message } };
    }
    case 'undo':
      return svc.opsUndoGroup(a.groupId);
    case 'access':
      return value(ai.accessList());
    case 'setAccess':
      ai.setAccess(a.directoryId, a.level);
      return value({});
    case 'setCapabilities':
      ai.setCapabilities(a.capabilities);
      return value({});
    case 'insights':
      return value(ai.insights(a.zone, { disabled: a.disabled }));
    case 'dismiss':
      ai.dismiss(a.id, a.stamp);
      return value({});
    case 'briefing':
      return value(ai.briefing(a.zone));
    case 'quietHours':
      return value(svc.settingsGetAll());
    default:
      return { ok: false, error: { code: 'IPC_FORBIDDEN', message: 'Unknown operation.' } };
  }
}
