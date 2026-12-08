import { type ReactNode, useId } from 'react';
import { cx } from '../utils/props.js';
import { Splitter } from './Splitter.js';
import styles from './shell.module.css';

export interface SplitPaneProps {
  /** Splitter name: "Resize agenda". */
  readonly label: string;
  /** `vertical` splitter = panes side by side. */
  readonly orientation?: 'vertical' | 'horizontal' | undefined;
  /** Size of the first (sized) pane, CSS px. */
  readonly size: number;
  readonly min: number;
  readonly max: number;
  readonly defaultSize: number;
  readonly onSizeChange: (size: number) => void;
  readonly collapsed?: boolean | undefined;
  readonly onCollapsedChange?: ((collapsed: boolean) => void) | undefined;
  readonly first: ReactNode;
  readonly second: ReactNode;
  readonly className?: string | undefined;
}

/** Two panes and a splitter (`role="separator"`). The first pane has the controlled size. */
export function SplitPane({
  label,
  orientation = 'vertical',
  size,
  min,
  max,
  defaultSize,
  onSizeChange,
  collapsed = false,
  onCollapsedChange,
  first,
  second,
  className,
}: SplitPaneProps): ReactNode {
  const id = useId();
  const dimension = orientation === 'vertical' ? 'inlineSize' : 'blockSize';
  return (
    <div className={cx(styles.splitPane, className)} data-orientation={orientation}>
      <div
        id={id}
        className={styles.pane}
        style={{ [dimension]: collapsed ? 0 : size, flex: 'none' }}
        hidden={collapsed}
      >
        {first}
      </div>
      <div className={styles.splitHost}>
        <Splitter
          label={label}
          controls={id}
          paneSide="start"
          orientation={orientation}
          size={size}
          min={min}
          max={max}
          defaultSize={defaultSize}
          onSizeChange={onSizeChange}
          collapsed={collapsed}
          {...(onCollapsedChange && { onCollapsedChange })}
        />
      </div>
      <div className={styles.paneRest}>{second}</div>
    </div>
  );
}
