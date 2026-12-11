/** A heading and a short list of places, for screens that use the sidebar to move around. */
import type { ReactNode } from 'react';

export function SidebarNav<T extends string>(props: {
  readonly title: string;
  readonly entries: readonly { readonly id: T; readonly label: string }[];
  readonly current: T;
  readonly onSelect: (id: T) => void;
}): ReactNode {
  return (
    <nav
      aria-label={props.title}
      style={{ padding: 8, display: 'grid', alignContent: 'start', gap: 2 }}
    >
      <strong style={{ padding: '4px 8px', fontSize: 12, textTransform: 'uppercase' }}>
        {props.title}
      </strong>
      {props.entries.map((entry) => {
        const here = entry.id === props.current;
        return (
          <button
            key={entry.id}
            type="button"
            aria-current={here ? 'true' : undefined}
            onClick={() => {
              props.onSelect(entry.id);
            }}
            style={{
              font: 'inherit',
              textAlign: 'start',
              color: 'inherit',
              border: 0,
              borderRadius: 6,
              padding: '6px 8px',
              cursor: 'pointer',
              fontWeight: here ? 600 : 400,
              background: here
                ? 'color-mix(in srgb, currentColor 14%, transparent)'
                : 'transparent',
            }}
          >
            {entry.label}
          </button>
        );
      })}
    </nav>
  );
}
