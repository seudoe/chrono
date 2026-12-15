/** The box every tab sits in: its header, its drag handle and its "Move to…" menu (prompt 15). */
import { createContext, useContext, type ReactNode } from 'react';
import { SidebarSection, SidebarView, type MenuEntry, type ViewHandle } from '@kalends/ui-kit';
import type { MoveChoice } from '../layout/workbench.js';
import { t } from './i18n.js';
import { choicesFor, chooseMove, dropBeforeView } from './layoutActions.js';
import { useExtensionUi } from './extensionUi.js';
import { useUi } from './store.js';
import { useViewIcons } from './viewIcons.js';
import { viewMeta, type ViewMeta } from './views.js';

export type Mode = 'single' | 'stacked' | 'bare';
export const Where = createContext<{ viewId: string; mode: Mode } | null>(null);

/** The titles and icons of tabs, including the ones extensions add. */
export function useMeta(): (id: string) => ViewMeta {
  const views = useExtensionUi().views;
  const icons = useViewIcons(views);
  return (id) => viewMeta(id, views, icons);
}

/**
 * The frame of one tab: its header (the grip to drag it, its actions, its context menu) in the
 * sidebar, and nothing but its body in the panel, whose title bar already names it.
 */
export function ViewBox(props: {
  readonly title: string;
  /** Always shown beside the title (actions show on hover). */
  readonly titleExtra?: ReactNode;
  readonly actions?: ReactNode;
  /** In a column with other tabs, take only the height of the content. */
  readonly fit?: boolean | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const where = useContext(Where);
  const layout = useUi((s) => s.layout);
  const folded = useUi((s) => s.collapsedViews);
  const heights = useUi((s) => s.sectionHeights);
  const meta = useMeta();
  const viewId = where?.viewId;

  const handle = ((): ViewHandle | undefined => {
    if (viewId === undefined) return undefined;
    const label = (c: MoveChoice): string =>
      c.kind === 'side'
        ? t('view.moveToSidebar')
        : c.kind === 'panel'
          ? t('view.moveToPanel')
          : t('view.join', {
              title: meta(
                layout.sidebar.concat(layout.panel).find((x) => x.id === c.container)?.views[0] ??
                  '',
              ).label,
            });
    const choices = choicesFor(viewId);
    const entries: MenuEntry[] = choices.map((c) => ({ id: c.id, label: label(c) }));
    return {
      id: viewId,
      menuLabel: t('view.options', { title: props.title }),
      entries,
      onAction: (entry) => {
        const choice = choices.find((c) => c.id === entry);
        if (choice !== undefined) chooseMove(viewId, choice);
      },
      onDropBefore: (d) => {
        dropBeforeView(d, viewId);
      },
    };
  })();

  if (where === null) return <>{props.children}</>;
  if (where.mode === 'single') {
    return (
      <SidebarView
        title={props.title}
        titleExtra={props.titleExtra}
        actions={props.actions}
        handle={handle}
      >
        {props.children}
      </SidebarView>
    );
  }
  if (where.mode === 'stacked') {
    const height = heights[where.viewId];
    return (
      <SidebarSection
        title={props.title}
        titleExtra={props.titleExtra}
        actions={props.actions}
        handle={handle}
        isExpanded={!folded.has(where.viewId)}
        onExpandedChange={(open) => {
          const next = new Set(folded);
          if (open) next.delete(where.viewId);
          else next.add(where.viewId);
          useUi.getState().set({ collapsedViews: next });
        }}
        height={height}
        fit={props.fit}
        onHeightChange={(h) => {
          const rest = Object.fromEntries(
            Object.entries(heights).filter(([k]) => k !== where.viewId),
          );
          useUi
            .getState()
            .set({ sectionHeights: h === undefined ? rest : { ...rest, [where.viewId]: h } });
        }}
      >
        {props.children}
      </SidebarSection>
    );
  }
  return (
    <div style={{ flex: 1, minBlockSize: 0, display: 'flex', flexDirection: 'column' }}>
      {props.actions !== undefined && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '4px 8px' }}>
          <div style={{ marginInlineEnd: 'auto' }}>{props.titleExtra}</div>
          {props.actions}
        </div>
      )}
      <div style={{ flex: 1, minBlockSize: 0, overflow: 'auto' }}>{props.children}</div>
    </div>
  );
}
