/** What the assistant tab and the AI settings show (prompt 09 §8, §10). */
import type { Preview } from '../data/assistantWrites.js';
import type { Insight, InsightKind } from '@kalends/core';

export type { Preview, PreviewRow } from '../data/assistantWrites.js';
export type { AccessLevel, AiCapabilities } from '../data/assistantAccess.js';
export type { AccessRow } from '../data/assistant.js';
export type { Insight, InsightKind };

export interface Proposal {
  readonly id: string;
  readonly title: string;
  readonly rationale?: string;
  readonly preview: Preview;
  /** Needs a second confirmation. */
  readonly warning?: string;
  readonly status: 'pending' | 'applied' | 'discarded' | 'undone';
  /** Why the last attempt to apply or undo failed. */
  readonly error?: string;
}

export type ThreadEntry =
  | { readonly type: 'user'; readonly text: string; readonly context?: string }
  | {
      readonly type: 'assistant';
      readonly text: string;
      readonly note?: 'stopped' | 'limit' | 'cut_off';
      readonly refs?: readonly { readonly id: string; readonly title: string }[];
    }
  | { readonly type: 'activity'; readonly tool: string; readonly args: string }
  | { readonly type: 'proposal'; readonly proposal: Proposal }
  | { readonly type: 'error'; readonly message: string };

export interface ThreadView {
  readonly entries: readonly ThreadEntry[];
  readonly busy: boolean;
}

export interface AssistantSettings {
  readonly strictness: 'standard' | 'always';
  readonly briefing: { readonly enabled: boolean; readonly time: string };
  readonly insightsOff: readonly InsightKind[];
  readonly notifyInsights: boolean;
}

export interface AssistantState {
  readonly status: 'ready' | 'signedOut' | 'offline' | 'unavailable';
  readonly provider: string | null;
  /** Whether speech can be turned into text. */
  readonly voice: boolean;
  readonly model: string | null;
  readonly quota: { readonly limit: number; readonly remaining: number } | null;
  /** The data notice has to be read before the first question. */
  readonly needsNotice: boolean;
  /** Pinned first, then the latest. */
  readonly threads: readonly {
    readonly id: string;
    readonly title: string;
    readonly pinned: boolean;
    readonly updatedAt: number;
  }[];
  readonly settings: AssistantSettings;
  /** Today's briefing, once its time has passed. */
  readonly briefing: string | null;
}

/** Pushed while an answer is written: a piece of text, or "read the thread again". */
export interface AssistantEvent {
  readonly threadId: string;
  readonly delta?: string;
}
