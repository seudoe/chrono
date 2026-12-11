import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ChronoProvider } from '@chrono/ui-kit';
import '@chrono/ui-kit/styles.css';
import { Card } from './Card.js';
import { Overlay } from './Overlay.js';

export async function start(el: HTMLElement): Promise<void> {
  const bridge = window.chronoCapture;
  const init = await bridge?.init();
  if (bridge === undefined || init === null || init === undefined) return;
  createRoot(el).render(
    <StrictMode>
      <ChronoProvider>
        {init.role === 'overlay' ? (
          <Overlay bridge={bridge} init={init.overlay} />
        ) : (
          <Card bridge={bridge} initial={init.view} />
        )}
      </ChronoProvider>
    </StrictMode>,
  );
}
