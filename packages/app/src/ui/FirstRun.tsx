import { useState, type ReactNode } from 'react';
import { Button, Dialog } from '@kalends/ui-kit';
import { attempt, createDirectory } from './actions.js';
import { t } from './i18n.js';
import { devHostProfile } from './launch.js';
import { saveSetting, useDirectories, useSettings } from './queries.js';

/** Shown once, on an empty profile (prompt 04 §9, first run). */
export function FirstRun(): ReactNode {
  const settings = useSettings().data;
  const dirs = useDirectories().data;
  const [closed, setClosed] = useState(false);
  // A development window is for the extension, not for getting to know the app.
  const fresh =
    devHostProfile === null &&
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
      await saveSetting('app.firstRunDone', true);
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
