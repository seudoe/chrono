import { revealView } from './layoutActions.js';
import { useUi } from './store.js';

/** Opens the editor on the selected item (the `E` key and the Edit command). */
export function startEditingSelected(): void {
  const s = useUi.getState();
  if (s.selection.itemId === null) return;
  s.set({ editing: true });
  revealView('details');
}
