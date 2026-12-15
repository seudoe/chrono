import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@kalends/ui-kit';
import { t } from './i18n.js';

interface State {
  readonly failed: boolean;
}

/** A render error shows a recovery screen instead of a blank window. Data is never affected. */
export class ErrorBoundary extends Component<{ readonly children: ReactNode }, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // eslint-disable-next-line no-console -- the only diagnostics channel for a render crash; shown in devtools
    console.error(error.message, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ padding: 32, display: 'grid', gap: 12, maxInlineSize: 480 }}>
        <h1 style={{ margin: 0, fontSize: 18 }}>{t('error.title')}</h1>
        <p style={{ margin: 0 }}>{t('error.body')}</p>
        <Button
          variant="primary"
          onPress={() => {
            window.location.reload();
          }}
        >
          {t('error.reload')}
        </Button>
      </div>
    );
  }
}
