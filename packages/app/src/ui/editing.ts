import { useUi } from './store.js';

/** Opens the editor on the selected item (the `E` key and the Edit command). */
export function startEditingSelected(): void {
  const s = useUi.getState();
  if (s.selection.itemId !== null)
    s.set({ editing: true, secondary: { ...s.secondary, collapsed: false } });
}
