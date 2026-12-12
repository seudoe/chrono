/** The icons extensions drew for their views, read once and kept as data addresses. */
import { useEffect } from 'react';
import { create } from 'zustand';
import type { ExtensionUiDto } from '../ipc/index.js';
import { api } from './api.js';

const useIcons = create<{ byKey: Readonly<Record<string, string>> }>(() => ({ byKey: {} }));
const asked = new Set<string>();

export const iconKey = (v: { extensionId: string; icon: string | null }): string =>
  `${v.extensionId}/${v.icon ?? ''}`;

/** Loads the icon of every view that has one; the result is read with \`useViewIcons\`. */
export function useViewIcons(views: ExtensionUiDto['views']): Readonly<Record<string, string>> {
  const byKey = useIcons((s) => s.byKey);
  useEffect(() => {
    for (const v of views) {
      if (v.icon === null) continue;
      const key = iconKey(v);
      if (asked.has(key)) continue;
      asked.add(key);
      void api.extensions.viewIcon({ id: v.extensionId, path: v.icon }).then((r) => {
        if (r.ok && r.value.dataUrl !== null) {
          const url = r.value.dataUrl;
          useIcons.setState((s) => ({ byKey: { ...s.byKey, [key]: url } }));
        }
      });
    }
  }, [views]);
  return byKey;
}
