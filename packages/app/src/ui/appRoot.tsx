import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { CalendarProvider, SynqroyProvider } from '@synqroy/ui-kit';
import '@synqroy/ui-kit/styles.css';
import { App } from './App.js';
import { ErrorBoundary } from './ErrorBoundary.js';
import { queryClient } from './queries.js';
import { useViewer } from './viewer.js';

function Root(): ReactNode {
  const v = useViewer();
  return (
    <SynqroyProvider theme={v.theme} density={v.density} locale={v.locale}>
      <CalendarProvider
        settings={{
          zone: v.zone,
          weekStart: v.weekStart,
          hourCycle: v.hourCycle,
          workingHours: v.workingHours,
          snapMinutes: v.snapMinutes,
        }}
      >
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </CalendarProvider>
    </SynqroyProvider>
  );
}

export function start(el: HTMLElement): void {
  createRoot(el).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <Root />
      </QueryClientProvider>
    </StrictMode>,
  );
}
