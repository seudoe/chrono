/** What the assistant tab remembers while the window is open, and how to open it. */
import { create } from 'zustand';
import { useUi } from './store.js';

export const useAssistant = create<{ threadId: string | null; draft: string }>(() => ({
  threadId: null,
  draft: '',
}));

export function openAssistant(draft?: string): void {
  if (draft !== undefined) useAssistant.setState({ draft });
  const ui = useUi.getState();
  ui.set({
    secondary: { ...ui.secondary, collapsed: false },
    secondaryTab: 'assistant',
    ...(['settings', 'extensions', 'devtools'].includes(ui.activity)
      ? { activity: 'calendar' }
      : {}),
  });
}
