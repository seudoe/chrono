import type { ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import type { Translate } from '../i18n/translator.js';
import { Icon } from '../icons/Icon.js';
import type { ResolutionTrace } from './model.js';
import styles from './trusted.module.css';

/** One-line explanation of an access decision, e.g. "Denied: “Examinations/” denies …". */
export function formatTrace(trace: ResolutionTrace, t: Translate): string {
  const level = t(`trusted.level.${trace.level}`);
  const subject = trace.subject ?? '';
  const verb = trace.allowed ? 'allow' : 'deny';
  let reason: string;
  switch (trace.step) {
    case 'restriction':
      reason = t('trusted.trace.restriction');
      break;
    case 'capability':
      reason = t('trusted.trace.capability', { level });
      break;
    case 'manager':
      reason = t('trusted.trace.manager', { level });
      break;
    case 'explicit':
      reason = t(`trusted.trace.explicit.${verb}`, { level, subject });
      break;
    case 'ancestor':
      reason = t(`trusted.trace.ancestor.${verb}`, { level, subject });
      break;
    case 'default':
      reason = t('trusted.trace.default', { level });
      break;
  }
  const verdict = t(trace.allowed ? 'trusted.trace.allowed' : 'trusted.trace.denied');
  return `${verdict}: ${reason}`;
}

export interface AccessTraceViewProps {
  readonly traces: readonly ResolutionTrace[];
  readonly label?: string | undefined;
}

/** Renders resolver traces as a readable list (prompt 03 §8). */
export function AccessTraceView({ traces, label }: AccessTraceViewProps): ReactNode {
  const { t } = useI18n();
  return (
    <ul className={styles.traces} aria-label={label ?? t('trusted.trace.label')}>
      {traces.map((trace, i) => (
        <li key={i} className={styles.trace} data-allowed={trace.allowed}>
          <Icon name={trace.allowed ? 'circle-check' : 'lock'} size="sm" />
          <span>
            {formatTrace(trace, t)}
            {trace.note !== undefined && (
              <span className={styles.muted}>{t('trusted.trace.note', { note: trace.note })}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
