import { useState, type ReactNode } from 'react';
import { Button, Dialog } from '@chrono/ui-kit';
import { api, unwrap } from './api.js';
import { attempt, createDirectory } from './actions.js';
import { t } from './i18n.js';
import { useDirectories, useSettings } from './queries.js';

/** Shown once, on an empty profile (prompt 04 §9, first run). */
export function FirstRun(): ReactNode {
  const settings = useSettings().data;
  const dirs = useDirectories().data;
  const [closed, setClosed] = useState(false);
  const fresh =
    settings !== undefined &&
    dirs !== undefined &&
    settings['app.firstRunDone'] !== true &&
    dirs.length === 0;

  const finish = (starter: boolean): void => {
    setClosed(true);
    void attempt(async () => {
      if (starter) {
        await createDirectory(null, t('welcome.personal'));
        await createDirectory(null, t('welcome.work'));
      }
      await unwrap(api.settings.set({ key: 'app.firstRunDone', value: true }));
    });
  };

  return (
    <Dialog
      title={t('welcome.title')}
      isOpen={fresh && !closed}
      onOpenChange={(o) => {
        if (!o) finish(false);
      }}
      actions={
        <>
          <Button
            variant="secondary"
            onPress={() => {
              finish(false);
            }}
          >
            {t('welcome.empty')}
          </Button>
          <Button
            variant="primary"
            onPress={() => {
              finish(true);
            }}
          >
            {t('welcome.starter')}
          </Button>
        </>
      }
    >
      <p style={{ margin: 0 }}>{t('welcome.body')}</p>
    </Dialog>
  );
}
