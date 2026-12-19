import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, screen, userEvent, waitFor, within } from 'storybook/test';
import { Button, IconButton } from '../forms/Button.js';
import { Checkbox, Switch } from '../forms/Choices.js';
import { KeyboardShortcut } from '../feedback/KeyboardShortcut.js';
import { ActivityBar, type ActivityItem } from './ActivityBar.js';
import { AppShell, type SidebarState } from './AppShell.js';
import { Panel, ScrollArea, Section, Toolbar } from './Layout.js';
import { PanelBar } from './PanelBar.js';
import styles from './shell.module.css';
import { ContainerBody, SidebarSection, SidebarView } from './Sidebar.js';
import { SplitPane } from './SplitPane.js';
import { StatusBar, type StatusItem } from './StatusBar.js';
import { TitleBar } from './TitleBar.js';

const meta: Meta = { title: 'Shell/App shell', parameters: { layout: 'fullscreen' } };
export default meta;

const ACTIVITY: readonly ActivityItem[] = [
  { id: 'explorer', label: 'Explorer', icon: 'folder' },
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'trackers', label: 'Trackers', icon: 'list', badge: 3 },
  { id: 'extensions', label: 'Extensions', icon: 'puzzle' },
  { id: 'account', label: 'Account', icon: 'user', group: 'bottom' },
  { id: 'settings', label: 'Settings', icon: 'settings', group: 'bottom' },
];

const STATUS: readonly StatusItem[] = [
  {
    id: 'sync',
    text: 'Synced',
    icon: 'circle-check',
    align: 'start',
    priority: 10,
    tooltip: 'All changes saved',
    onPress: () => undefined,
  },
  { id: 'items', text: '12 items today', align: 'start', priority: 1 },
  {
    id: 'tz',
    text: 'Europe/London',
    icon: 'clock',
    align: 'end',
    priority: 5,
    onPress: () => undefined,
  },
  { id: 'week', text: 'Week 49', align: 'end', priority: 2 },
];

function ActivityDemo() {
  const [order, setOrder] = useState<readonly string[]>([
    'explorer',
    'search',
    'trackers',
    'extensions',
  ]);
  const [active, setActive] = useState<string | null>('explorer');
  const items = [
    ...order.flatMap((id) => ACTIVITY.filter((i) => i.id === id)),
    ...ACTIVITY.filter((i) => i.group === 'bottom'),
  ];
  const move = (id: string, to: number): void => {
    const rest = order.filter((x) => x !== id);
    rest.splice(Math.max(0, Math.min(rest.length, to)), 0, id);
    setOrder(rest);
  };
  return (
    <div style={{ display: 'flex', blockSize: '24rem' }}>
      <nav aria-label="Views">
        <ActivityBar
          items={items}
          activeId={active}
          onActivate={setActive}
          onNudge={(id, by) => {
            move(id, order.indexOf(id) + by);
          }}
          onDropOn={(d, target) => {
            if (d.kind === 'container') {
              move(d.id, 'index' in target ? target.index : order.indexOf(target.container));
            }
          }}
        />
      </nav>
      <output style={{ padding: 'var(--space-5)' }}>Order: {order.join(', ')}</output>
    </div>
  );
}

/**
 * One Tab stop with arrow-key navigation; `aria-pressed` marks the active view; badges are part
 * of the accessible name. The context menu (Shift+F10) moves items; icons can be dragged.
 */
export const ActivityBarKeyboard: StoryObj = {
  render: () => <ActivityDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const explorer = canvas.getByRole('button', { name: 'Explorer' });
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');
    await expect(canvas.getByRole('button', { name: 'Trackers, 3 notifications' })).toBeVisible();

    await userEvent.tab();
    await expect(explorer).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('button', { name: 'Search' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    await expect(canvas.getByRole('button', { name: 'Settings' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    await expect(explorer).toHaveFocus();

    // Keyboard reordering: Explorer → Move down.
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');
    const menu = await screen.findByRole('menu', { name: 'Options for Explorer' });
    await expect(within(menu).getByRole('menuitem', { name: 'Move up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Move down' }));
    await expect(canvas.getByText('Order: search, explorer, trackers, extensions')).toBeVisible();
    await waitFor(() => expect(explorer).toHaveFocus());

    // Pointer drag: drop Extensions onto Search (before it).
    const dt = new DataTransfer();
    const search2 = canvas.getByRole('button', { name: 'Search' });
    await fireEvent.dragStart(canvas.getByRole('button', { name: 'Extensions' }), {
      dataTransfer: dt,
    });
    await fireEvent.dragOver(search2, { dataTransfer: dt });
    await fireEvent.drop(search2, { dataTransfer: dt });
    await expect(canvas.getByText('Order: extensions, search, explorer, trackers')).toBeVisible();
  },
};

function ShellDemo() {
  const [sidebar, setSidebar] = useState<SidebarState>({ size: 260, collapsed: false });
  const [panel, setPanel] = useState<SidebarState>({ size: 300, collapsed: false });
  const [position, setPosition] = useState<'right' | 'bottom'>('right');
  const [active, setActive] = useState<string | null>('explorer');
  const [focusMode, setFocusMode] = useState(false);

  const activate = (id: string): void => {
    if (id === active && !sidebar.collapsed) setSidebar({ ...sidebar, collapsed: true });
    else {
      setActive(id);
      setSidebar({ ...sidebar, collapsed: false });
    }
  };

  return (
    <AppShell
      focusMode={focusMode}
      titleBar={
        <TitleBar
          insetStart={72}
          leading="Synqroy"
          center={
            <Button variant="secondary" icon="search">
              Search items and commands <KeyboardShortcut keys="Mod+K" />
            </Button>
          }
          trailing={
            <IconButton
              icon="panel-right"
              label="Toggle panel"
              onPress={() => {
                setPanel({ ...panel, collapsed: !panel.collapsed });
              }}
            />
          }
        />
      }
      activityBar={
        <ActivityBar
          items={ACTIVITY}
          activeId={sidebar.collapsed ? null : active}
          onActivate={activate}
          onNudge={() => undefined}
          onDropOn={() => undefined}
        />
      }
      sidebar={
        <SidebarView title="Explorer" actions={<IconButton icon="plus" label="New directory" />}>
          <SidebarSection
            title="Directories"
            actions={<IconButton icon="refresh" label="Refresh directories" />}
          >
            <p style={{ padding: 'var(--space-3) var(--space-5)' }}>Work, Study, Health</p>
          </SidebarSection>
          <SidebarSection title="Saved views" defaultExpanded={false}>
            <p style={{ padding: 'var(--space-3) var(--space-5)' }}>This week’s deadlines</p>
          </SidebarSection>
        </SidebarView>
      }
      sidebarLabel="Explorer"
      sidebarState={sidebar}
      onSidebarStateChange={setSidebar}
      panel={
        <>
          <PanelBar
            tabs={[
              { id: 'details', title: 'Details' },
              { id: 'assistant', title: 'Assistant' },
            ]}
            activeId="details"
            onSelect={() => undefined}
            onDropOn={() => undefined}
            onNudge={() => undefined}
            onMoveToSidebar={() => undefined}
            position={position}
            onTogglePosition={() => {
              setPosition(position === 'right' ? 'bottom' : 'right');
            }}
            onClose={() => {
              setPanel({ ...panel, collapsed: true });
            }}
          />
          <div className={styles.panelBody}>
            <p style={{ padding: 'var(--space-5)' }}>Dentist, 14:00–15:00</p>
          </div>
        </>
      }
      panelLabel="Details"
      panelState={panel}
      panelPosition={position}
      onPanelStateChange={setPanel}
      statusBar={<StatusBar items={STATUS} liveMessage="" />}
      mainLabel="Calendar"
    >
      <div style={{ padding: 'var(--space-6)' }}>
        <Switch isSelected={focusMode} onChange={setFocusMode}>
          Focus mode
        </Switch>
      </div>
    </AppShell>
  );
}

/** The whole shell at rest (no interaction): the reference for visual review. */
export const Overview: StoryObj = { render: () => <ShellDemo /> };

/**
 * Landmarks, F6 region cycling, splitter keyboard resizing (±8 / ±32 / Home collapses, Enter
 * restores), the active activity item collapsing its side bar, and focus mode.
 */
export const FullShell: StoryObj = {
  render: () => <ShellDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('banner')).toBeVisible();
    await expect(canvas.getByRole('navigation', { name: 'Views' })).toBeVisible();
    await expect(canvas.getByRole('complementary', { name: 'Explorer' })).toBeVisible();
    await expect(canvas.getByRole('complementary', { name: 'Details' })).toBeVisible();
    await expect(canvas.getByRole('main', { name: 'Calendar' })).toBeVisible();
    await expect(canvas.getByRole('contentinfo')).toBeVisible();

    // F6 cycles title → activity → sidebar → main → panel → status → title.
    const search = canvas.getByRole('button', { name: /Search items and commands/ });
    search.focus();
    await userEvent.keyboard('{F6}');
    await expect(canvas.getByRole('button', { name: 'Explorer' })).toHaveFocus();
    await userEvent.keyboard('{F6}');
    await expect(canvas.getByRole('complementary', { name: 'Explorer' })).toContainElement(
      document.activeElement as HTMLElement,
    );
    await userEvent.keyboard('{F6}');
    await expect(canvas.getByRole('main')).toContainElement(document.activeElement as HTMLElement);
    await userEvent.keyboard('{Shift>}{F6}{/Shift}');
    await expect(canvas.getByRole('complementary', { name: 'Explorer' })).toContainElement(
      document.activeElement as HTMLElement,
    );

    // Section collapse.
    const saved = canvas.getByRole('button', { name: 'Saved views' });
    await expect(saved).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(saved);
    await expect(canvas.getByText('This week’s deadlines')).toBeVisible();

    // Splitter.
    const splitter = canvas.getByRole('separator', { name: 'Resize primary side bar' });
    await expect(splitter).toHaveAttribute('aria-valuenow', '260');
    splitter.focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(splitter).toHaveAttribute('aria-valuenow', '268');
    await userEvent.keyboard('{Shift>}{ArrowLeft}{/Shift}');
    await expect(splitter).toHaveAttribute('aria-valuenow', '236');
    await expect(
      canvas.getByRole('complementary', { name: 'Explorer' }).getBoundingClientRect().width,
    ).toBe(236);
    await userEvent.keyboard('{End}');
    await expect(splitter).toHaveAttribute('aria-valuenow', '640');
    await userEvent.dblClick(splitter);
    await expect(splitter).toHaveAttribute('aria-valuenow', '260');
    await userEvent.keyboard('{Home}');
    await expect(canvas.queryByRole('complementary', { name: 'Explorer' })).toBeNull();

    // Activity item brings it back; pressing it again collapses it.
    const explorer = canvas.getByRole('button', { name: 'Explorer' });
    await expect(explorer).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(explorer);
    await expect(canvas.getByRole('complementary', { name: 'Explorer' })).toBeVisible();
    await expect(explorer).toHaveAttribute('aria-pressed', 'true');

    // Panel splitter: it sizes a pane at the end, so ArrowLeft grows it; Enter collapses.
    const split2 = canvas.getByRole('separator', { name: 'Resize panel' });
    split2.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(split2).toHaveAttribute('aria-valuenow', '308');
    await userEvent.keyboard('{Enter}');
    await expect(canvas.queryByRole('complementary', { name: 'Details' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Toggle panel' }));
    await expect(canvas.getByRole('complementary', { name: 'Details' })).toBeVisible();

    // The X hides the whole panel, title bar included; the button moves it to the bottom.
    await userEvent.click(canvas.getByRole('button', { name: 'Move panel to the bottom' }));
    await expect(canvas.getByRole('button', { name: 'Move panel to the right' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Close panel' }));
    await expect(canvas.queryByRole('tablist', { name: 'Panel views' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Toggle panel' }));
    await expect(canvas.getByRole('tab', { name: 'Details' })).toBeVisible();

    // Focus mode leaves only the title bar and main.
    await userEvent.click(canvas.getByRole('switch', { name: 'Focus mode' }));
    await waitFor(() => expect(canvas.queryByRole('navigation')).toBeNull());
    await expect(canvas.queryByRole('complementary')).toBeNull();
    await expect(canvas.queryByRole('contentinfo')).toBeNull();
    await expect(canvas.getByRole('banner')).toBeVisible();
  },
};

function StatusDemo() {
  const [message, setMessage] = useState('');
  return (
    <div style={{ display: 'grid', gap: 'var(--space-5)', padding: 'var(--space-5)' }}>
      <Button
        onPress={() => {
          setMessage('Sync paused: offline');
        }}
      >
        Go offline
      </Button>
      <div style={{ inlineSize: '100%' }}>
        <StatusBar items={STATUS} liveMessage={message} />
      </div>
      <div style={{ inlineSize: '15rem' }} data-testid="narrow">
        <StatusBar items={STATUS} />
      </div>
    </div>
  );
}

/** Live sync messages; when narrow, low-priority items move into a "More" menu. */
export const StatusBarOverflow: StoryObj = {
  render: () => <StatusDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Go offline' }));
    await expect(canvas.getAllByRole('status')[0]).toHaveTextContent('Sync paused: offline');

    const narrow = within(canvas.getByTestId('narrow'));
    const more = await narrow.findByRole('button', { name: 'More status items' });
    await expect(narrow.getByRole('button', { name: /Synced/ })).toBeVisible();
    // The aria-hidden ruler keeps a copy of every item for measuring; ignore it.
    await expect(
      narrow.queryByText('12 items today', { ignore: '[aria-hidden="true"] *' }),
    ).toBeNull();
    await userEvent.click(more);
    const menu = await screen.findByRole('menu', { name: 'More status items' });
    await expect(within(menu).getByRole('menuitem', { name: '12 items today' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.keyboard('{Escape}');
  },
};

function SplitDemo() {
  const [size, setSize] = useState(200);
  return (
    <div style={{ blockSize: '16rem', border: '1px solid var(--divider-subtle)' }}>
      <SplitPane
        label="Resize agenda"
        size={size}
        min={120}
        max={400}
        defaultSize={200}
        onSizeChange={setSize}
        first={<p style={{ padding: 'var(--space-4)' }}>Agenda</p>}
        second={<p style={{ padding: 'var(--space-4)' }}>Week</p>}
      />
    </div>
  );
}

/** Pointer drag and keyboard resizing, clamped to min/max; Home goes to the minimum when not collapsible. */
export const SplitPaneResize: StoryObj = {
  render: () => <SplitDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const splitter = canvas.getByRole('separator', { name: 'Resize agenda' });
    const box = splitter.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: splitter, coords: { clientX: x, clientY: y } },
      { target: splitter, coords: { clientX: x + 40, clientY: y } },
      { keys: '[/MouseLeft]', target: splitter, coords: { clientX: x + 40, clientY: y } },
    ]);
    await expect(splitter).toHaveAttribute('aria-valuenow', '240');
    splitter.focus();
    await userEvent.keyboard('{Home}');
    await expect(splitter).toHaveAttribute('aria-valuenow', '120');
    await userEvent.keyboard('{ArrowLeft}');
    await expect(splitter).toHaveAttribute('aria-valuenow', '120');
  },
};

/** Panel, Section, APG toolbar and a keyboard-scrollable region. */
export const LayoutPrimitives: StoryObj = {
  render: () => (
    <div style={{ padding: 'var(--space-5)', maxInlineSize: '32rem' }}>
      <Panel title="Today" actions={<IconButton icon="more" label="Today options" />}>
        <Toolbar label="Formatting">
          <Button variant="secondary">Bold</Button>
          <Button variant="secondary">Italic</Button>
          <Button variant="secondary">Link</Button>
        </Toolbar>
        <Section title="Reminders">
          <Checkbox>Show completed</Checkbox>
        </Section>
        <ScrollArea label="Log" maxBlockSize="5rem">
          {Array.from({ length: 12 }, (_, i) => (
            <p key={i}>Log entry {i + 1}</p>
          ))}
        </ScrollArea>
      </Panel>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('region', { name: 'Today' })).toBeVisible();
    await userEvent.tab();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Bold' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('button', { name: 'Italic' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('checkbox', { name: 'Show completed' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('region', { name: 'Log' })).toHaveFocus();
  },
};

/** In right-to-left layouts the arrows follow the reading direction: ArrowLeft grows a start pane. */
export const SplitPaneRtl: StoryObj = {
  render: () => (
    <div dir="rtl">
      <SplitDemo />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const splitter = within(canvasElement).getByRole('separator', { name: 'Resize agenda' });
    splitter.focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(splitter).toHaveAttribute('aria-valuenow', '208');
    await userEvent.keyboard('{Shift>}{ArrowRight}{/Shift}');
    await expect(splitter).toHaveAttribute('aria-valuenow', '176');
  },
};

function MovableDemo(): React.ReactNode {
  const [log, setLog] = useState<readonly string[]>([]);
  const note = (line: string): void => {
    setLog((l) => [...l, line]);
  };
  const handle = (id: string) => ({
    id,
    menuLabel: `Options for ${id}`,
    entries: [{ id: 'to-panel', label: 'Move to panel' }],
    onAction: (entry: string) => {
      note(`${id} ${entry}`);
    },
    onDropBefore: (d: { id: string }) => {
      note(`${d.id} before ${id}`);
    },
  });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', blockSize: '28rem' }}>
      <PanelBar
        tabs={[
          { id: 'details', title: 'Details' },
          { id: 'assistant', title: 'Assistant' },
        ]}
        activeId="details"
        position="right"
        onSelect={(id) => {
          note(`select ${id}`);
        }}
        onDropOn={(d, target) => {
          note(`${d.id} on ${'container' in target ? target.container : String(target.index)}`);
        }}
        onNudge={(id, by) => {
          note(`nudge ${id} ${String(by)}`);
        }}
        onMoveToSidebar={(id) => {
          note(`side ${id}`);
        }}
        onTogglePosition={() => {
          note('position');
        }}
        onClose={() => {
          note('close');
        }}
      />
      <ContainerBody
        containerId="details"
        onDropInto={(d) => {
          note(`${d.id} joins`);
        }}
      >
        <SidebarSection title="Folders" handle={handle('folders')}>
          Folder list
        </SidebarSection>
        <SidebarSection title="Views" handle={handle('views')}>
          Saved views
        </SidebarSection>
        <SidebarView title="Search" handle={handle('search')}>
          Results
        </SidebarView>
      </ContainerBody>
      <output>{log.join('; ')}</output>
    </div>
  );
}

/** Tabs move by dragging, and by their context menus from the keyboard (decision N119). */
export const MovableTabs: StoryObj = {
  render: () => <MovableDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const logged = (text: string): Promise<void> =>
      expect(canvas.getByRole('status')).toHaveTextContent(text);
    const part = (selector: string): HTMLElement => {
      const found = canvasElement.querySelector<HTMLElement>(selector);
      if (found === null) throw new Error(selector);
      return found;
    };
    const drag = async (from: HTMLElement, to: HTMLElement): Promise<void> => {
      const dataTransfer = new DataTransfer();
      await fireEvent.dragStart(from, { dataTransfer });
      await fireEvent.dragOver(to, { dataTransfer });
      await fireEvent.dragLeave(to, { dataTransfer });
      await fireEvent.dragOver(to, { dataTransfer });
      await fireEvent.drop(to, { dataTransfer });
      await fireEvent.dragEnd(from, { dataTransfer });
    };

    const details = canvas.getByRole('tab', { name: 'Details' });
    const assistant = canvas.getByRole('tab', { name: 'Assistant' });
    await userEvent.click(assistant);
    await logged('select assistant');
    details.focus();
    await userEvent.keyboard('{ArrowRight}{End}{Home}{ArrowLeft}');

    for (const [name, result] of [
      ['Move right', 'nudge details 1'],
      ['Move to side bar', 'side details'],
    ] as const) {
      details.focus();
      await userEvent.keyboard('{Shift>}{F10}{/Shift}');
      await userEvent.click(await screen.findByRole('menuitem', { name }));
      await logged(result);
    }
    await fireEvent.contextMenu(assistant);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move left' }));
    await logged('nudge assistant -1');

    await drag(part('[data-view="folders"]'), details);
    await logged('folders on details');
    await drag(part('[data-container="assistant"]'), details);
    await logged('assistant on 0');
    // Into the middle of another title joins the two.
    const box = details.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    const at = { dataTransfer, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 };
    await fireEvent.dragStart(part('[data-container="assistant"]'), { dataTransfer });
    await fireEvent.dragOver(details, at);
    await fireEvent.drop(details, at);
    await logged('assistant on details');
    await drag(part('[data-view="views"]'), part('[data-view="folders"]'));
    await logged('views before folders');
    await drag(part('[data-view="search"]'), part('output').previousElementSibling as HTMLElement);
    await logged('search joins');

    await fireEvent.contextMenu(part('[data-view="search"]'));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Move to panel' }));
    await logged('search to-panel');

    await userEvent.click(canvas.getByRole('button', { name: 'Move panel to the bottom' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Close panel' }));
    await logged('close');
  },
};
