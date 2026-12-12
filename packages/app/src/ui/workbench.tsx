/** The places tabs live in: the sidebar and the panel, and the box every tab sits in (prompt 15). */
import type { ReactNode } from 'react';
import { ActivityBar, ContainerBody, PanelBar, type ActivityItem } from '@chrono/ui-kit';
import type { Container, Place } from '../layout/model.js';
import { SETTINGS } from '../layout/workbench.js';
import { t } from './i18n.js';
import {
  dropOn,
  moveContainerBy,
  moveContainerToPlace,
  openSettings,
  togglePanel,
} from './layoutActions.js';
import { SettingsNav } from './SettingsNav.js';
import { useUi } from './store.js';
import { ViewContent } from './ViewContent.js';
import { useMeta, Where, type Mode } from './viewBox.js';
import type { Viewer } from './viewer.js';

function ContainerView(props: {
  readonly place: Place;
  readonly container: Container;
  readonly viewer: Viewer;
}): ReactNode {
  const { place, container, viewer } = props;
  const mode: Mode =
    container.views.length > 1 ? 'stacked' : place === 'sidebar' ? 'single' : 'bare';
  return (
    <ContainerBody
      containerId={container.id}
      onDropInto={(dragged) => {
        dropOn(dragged, place, { container: container.id });
      }}
    >
      {container.views.map((id) => (
        <Where.Provider key={id} value={{ viewId: id, mode }}>
          <ViewContent id={id} viewer={viewer} />
        </Where.Provider>
      ))}
    </ContainerBody>
  );
}

export function SidebarHost({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const layout = useUi((s) => s.layout);
  const open = useUi((s) => s.open.sidebar);
  if (open === SETTINGS) return <SettingsNav />;
  const container = layout.sidebar.find((c) => c.id === open);
  return container === undefined ? null : (
    <ContainerView place="sidebar" container={container} viewer={viewer} />
  );
}

export function PanelHost({ viewer }: { readonly viewer: Viewer }): ReactNode {
  const layout = useUi((s) => s.layout);
  const open = useUi((s) => s.open.panel);
  const position = useUi((s) => s.panelPosition);
  const meta = useMeta();
  const container = layout.panel.find((c) => c.id === open) ?? layout.panel[0];
  return (
    <>
      <PanelBar
        tabs={layout.panel.map((c) => ({ id: c.id, title: meta(c.views[0] ?? '').label }))}
        activeId={container?.id ?? null}
        onSelect={(id) => {
          useUi.getState().set({ open: { ...useUi.getState().open, panel: id } });
        }}
        onDropOn={(d, target) => {
          dropOn(d, 'panel', target);
        }}
        onNudge={moveContainerBy}
        onMoveToSidebar={(id) => {
          moveContainerToPlace(id, 'sidebar');
        }}
        position={position}
        onTogglePosition={() => {
          useUi.getState().set({ panelPosition: position === 'right' ? 'bottom' : 'right' });
        }}
        onClose={togglePanel}
      />
      <div style={{ flex: 1, minBlockSize: 0, display: 'flex', flexDirection: 'column' }}>
        {container !== undefined && (
          <ContainerView key={container.id} place="panel" container={container} viewer={viewer} />
        )}
      </div>
    </>
  );
}

/** The activity bar: one icon per sidebar container, then Settings. */
export function ActivityHost(): ReactNode {
  const layout = useUi((s) => s.layout);
  const open = useUi((s) => s.open.sidebar);
  const collapsed = useUi((s) => s.sidebar.collapsed);
  const meta = useMeta();
  const items: ActivityItem[] = [
    ...layout.sidebar.map((c): ActivityItem => {
      const top = meta(c.views[0] ?? '');
      return {
        id: c.id,
        label: top.label,
        icon: top.icon,
        ...(top.iconUrl === undefined ? {} : { iconUrl: top.iconUrl }),
        ...(top.badge === undefined ? {} : { badge: top.badge }),
      };
    }),
    { id: SETTINGS, label: t('nav.settings'), icon: 'settings', group: 'bottom' },
  ];
  return (
    <ActivityBar
      items={items}
      activeId={collapsed ? null : open}
      onActivate={(id) => {
        const ui = useUi.getState();
        if (id === open && !collapsed) {
          ui.set({ sidebar: { ...ui.sidebar, collapsed: true } });
          return;
        }
        if (id === SETTINGS) openSettings();
        else {
          ui.set({
            open: { ...ui.open, sidebar: id },
            sidebar: { ...ui.sidebar, collapsed: false },
          });
        }
      }}
      onDropOn={(d, target) => {
        dropOn(d, 'sidebar', target);
      }}
      onNudge={moveContainerBy}
      onMoveToPanel={(id) => {
        moveContainerToPlace(id, 'panel');
      }}
    />
  );
}
