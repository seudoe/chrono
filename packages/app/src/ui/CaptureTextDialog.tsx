/** "Capture from text": paste, read, and the review card takes it from there. */
import { useState, type ReactNode } from 'react';
import { Button, Dialog } from '@kalends/ui-kit';
import { attempt } from './actions.js';
import { api, unwrap } from './api.js';
import { t } from './i18n.js';
import { useUi } from './store.js';

export function CaptureTextDialog(): ReactNode {
  const open = useUi((s) => s.captureTextOpen);
  const [text, setText] = useState('');
  const close = (): void => {
    useUi.getState().set({ captureTextOpen: false });
  };
  return (
    <Dialog
      title={t('capture.fromText')}
      isOpen={open}
      onOpenChange={(o) => {
        if (!o) close();
      }}
      actions={
        <>
          <Button variant="secondary" onPress={close}>
            {t('editor.cancel')}
          </Button>
          <Button
            variant="primary"
            isDisabled={text.trim() === ''}
            onPress={() => {
              void attempt(async () => {
                await unwrap(api.capture.start({ source: 'text', text }));
                setText('');
                close();
              });
            }}
          >
            {t('capture.readText')}
          </Button>
        </>
      }
    >
      <textarea
        aria-label={t('capture.textLabel')}
        placeholder={t('capture.textLabel')}
        value={text}
        maxLength={40_000}
        rows={10}
        style={{ inlineSize: '100%', boxSizing: 'border-box', font: 'inherit' }}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
    </Dialog>
  );
}
