import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { KalendsProvider } from '@kalends/ui-kit';
import '@kalends/ui-kit/styles.css';
import { Card } from './Card.js';
import { Overlay } from './Overlay.js';

export async function start(el: HTMLElement): Promise<void> {
  const bridge = window.kalendsCapture;
  const init = await bridge?.init();
  if (bridge === undefined || init === null || init === undefined) return;
  createRoot(el).render(
    <StrictMode>
      <KalendsProvider>
        {init.role === 'overlay' ? (
          <Overlay bridge={bridge} init={init.overlay} />
        ) : (
          <Card bridge={bridge} initial={init.view} />
        )}
      </KalendsProvider>
    </StrictMode>,
  );
}
