import { useState, type ReactNode } from 'react';
import { Button } from '../forms/Button.js';
import { RadioGroup } from '../forms/Choices.js';
import { useI18n } from '../i18n/I18nProvider.js';
import { Dialog } from '../overlays/Dialog.js';
import styles from './editors.module.css';
import { planScopes, type EditScope, type ScopeFacts } from './scope-model.js';

export interface RecurrenceScopeDialogProps extends ScopeFacts {
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onApply: (scope: EditScope) => void;
  /** Initially selected scope (falls back to "this" when not offered). */
  readonly defaultScope?: EditScope | undefined;
}

/**
 * "This / This and following / All" choice for a recurring edit (prompt 03 §6). Only scopes
 * that make sense are offered; scopes that drop exceptions say how many.
 */
export function RecurrenceScopeDialog({
  isOpen,
  onOpenChange,
  onApply,
  defaultScope = 'this',
  ...facts
}: RecurrenceScopeDialogProps): ReactNode {
  const { t } = useI18n();
  const plan = planScopes(facts);
  const [picked, setPicked] = useState<EditScope>(defaultScope);
  const scope = plan.scopes.includes(picked) ? picked : 'this';
  const orphans = plan.orphans[scope];
  const warning =
    scope === 'following' && orphans > 0
      ? t('recurrence.scope.orphanFollowing', { n: orphans })
      : scope === 'all' && orphans > 0
        ? t('recurrence.scope.orphanAll', { n: orphans })
        : undefined;
  return (
    <Dialog
      title={t('recurrence.scope.title')}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width="small"
      actions={
        <>
          <Button
            variant="secondary"
            onPress={() => {
              onOpenChange(false);
            }}
          >
            {t('dialog.cancel')}
          </Button>
          <Button
            variant="primary"
            onPress={() => {
              onApply(scope);
              onOpenChange(false);
            }}
          >
            {t('recurrence.scope.apply')}
          </Button>
        </>
      }
    >
      <div className={styles.stack}>
        <RadioGroup
          label={t('recurrence.scope.body')}
          options={plan.scopes.map((s) => ({ id: s, label: t(`recurrence.scope.${s}`) }))}
          value={scope}
          onChange={(v) => {
            setPicked(v as EditScope);
          }}
        />
        {facts.isFirst && (facts.canEditSeries ?? true) && (
          <p className={styles.muted}>{t('recurrence.scope.firstOnly')}</p>
        )}
        {warning !== undefined && (
          <p className={styles.warning} role="status">
            {warning}
          </p>
        )}
      </div>
    </Dialog>
  );
}
