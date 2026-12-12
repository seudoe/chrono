/** What the assistant tab remembers while the window is open, and how to open it. */
import { create } from 'zustand';
import { revealView } from './layoutActions.js';

const LAST = 'chrono.assistant.thread';
/** Absent where this is imported outside a window. */
const storage = typeof localStorage === 'undefined' ? undefined : localStorage;

export const useAssistant = create<{ threadId: string | null; draft: string }>(() => ({
  // The conversation that was open last time, so the next message carries on with it.
  threadId: storage?.getItem(LAST) ?? null,
  draft: '',
}));

useAssistant.subscribe(({ threadId }) => {
  if (threadId === null) storage?.removeItem(LAST);
  else storage?.setItem(LAST, threadId);
});

export function openAssistant(draft?: string): void {
  if (draft !== undefined) useAssistant.setState({ draft });
  revealView('assistant');
}
