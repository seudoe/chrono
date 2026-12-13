/** Asking for the form of a new item, from anywhere in the app. */
import { revealView } from './layoutActions.js';
import { useUi } from './store.js';

/** Without a directory of its own, the item goes into the one selected under Directories. */
export function requestNewItem(draft: Record<string, unknown> = {}): void {
  const state = useUi.getState();
  const { folder } = state;
  state.set({
    creating: {
      draft: folder === null || 'directoryId' in draft ? draft : { directoryId: folder, ...draft },
    },
  });
  revealView('details');
}
