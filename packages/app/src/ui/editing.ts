import { api } from './api.js';
import { revealView } from './layoutActions.js';
import { useUi } from './store.js';

/** Opens the editor on the selected item (the `E` key and the Edit command). */
export function startEditingSelected(): void {
  const id = useUi.getState().selection.itemId;
  if (id === null) return;
  void api.items.get({ id }).then((r) => {
    const s = useUi.getState();
    if (s.selection.itemId !== id) return;
    if (r.ok && r.value.item.locked === true) {
      s.set({ lockedItem: id });
      return;
    }
    s.set({ editing: true });
    revealView('details');
  });
}
