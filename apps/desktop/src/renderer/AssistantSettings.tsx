/** AI settings: what the assistant may see and do, and what it brings up by itself (09 §10). */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { INSIGHT_KINDS } from '@chrono/core';
import { Button, Select, Switch, TextField } from '@chrono/ui-kit';
import type {
  AccessLevel,
  AccessRow,
  AiCapabilities,
  AssistantSettings as Settings,
  AssistantState,
} from '../shared/ipc/assistant.js';
import { attempt } from './actions.js';
import { api, unwrap } from './api.js';
import { t } from './i18n.js';

const quiet = { margin: 0, fontSize: 12, opacity: 0.75 } as const;
const LEVELS: readonly AccessLevel[] = ['inherit', 'full', 'read', 'busy', 'none'];
const CAPABILITIES = ['create', 'update', 'move', 'delete'] as const;

export function AssistantSettings(): ReactNode {
  const [state, setState] = useState<AssistantState>();
  const [access, setAccess] = useState<{ folders: AccessRow[]; capabilities: AiCapabilities }>();
  const [time, setTime] = useState<string>();

  const reload = useCallback(async () => {
    setState(await unwrap(api.assistant.state({})));
    setAccess(await unwrap(api.assistant.access({})));
  }, []);
  useEffect(() => {
    void attempt(reload);
  }, [reload]);

  const save = (patch: Partial<Settings>): void => {
    void attempt(async () => {
      await unwrap(api.assistant.settings({ patch: patch as never }));
      await reload();
    });
  };
  const grant = (params: Parameters<typeof api.assistant.access>[0]): void => {
    void attempt(async () => {
      setAccess(await unwrap(api.assistant.access(params)));
    });
  };

  if (state === undefined || access === undefined) return null;
  const { settings } = state;
  return (
    <section style={{ display: 'grid', gap: 10 }} aria-label={t('ai.settings')}>
      <h2 style={{ fontSize: 14, margin: 0 }}>{t('ai.settings')}</h2>
      <p style={quiet}>{t('ai.noticeBody', { provider: state.provider ?? t('ai.theProvider') })}</p>
      {state.quota !== null && (
        <p style={quiet}>
          {t('ai.usage', { count: state.quota.remaining, limit: state.quota.limit })}
        </p>
      )}

      <strong>{t('ai.access')}</strong>
      <p style={quiet}>{t('ai.accessHelp')}</p>
      {access.folders.map((f) => (
        <div
          key={f.directoryId}
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            paddingInlineStart: f.depth * 16,
          }}
        >
          <Select
            label={t('ai.accessFor', { name: f.name })}
            options={LEVELS.map((level) => ({ id: level, label: t(`ai.level_${level}`) }))}
            value={f.level}
            onChange={(level) => {
              if (level !== null) {
                grant({ directoryId: f.directoryId, level: String(level) as AccessLevel });
              }
            }}
          />
        </div>
      ))}
      {CAPABILITIES.map((c) => (
        <Switch
          key={c}
          isSelected={access.capabilities[c]}
          onChange={(on) => {
            grant({ capabilities: { ...access.capabilities, [c]: on } });
          }}
        >
          {t(`ai.may_${c}`)}
        </Switch>
      ))}

      <Switch
        isSelected={settings.strictness === 'always'}
        onChange={(on) => {
          save({ strictness: on ? 'always' : 'standard' });
        }}
      >
        {t('ai.alwaysAsk')}
      </Switch>
      <Switch
        isSelected={settings.briefing.enabled}
        onChange={(enabled) => {
          save({ briefing: { ...settings.briefing, enabled } });
        }}
      >
        {t('ai.briefingOn')}
      </Switch>
      <TextField
        label={t('ai.briefingTime')}
        value={time ?? settings.briefing.time}
        onChange={setTime}
        onBlur={() => {
          if (time !== undefined && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
            save({ briefing: { ...settings.briefing, time } });
          }
          setTime(undefined);
        }}
      />
      <Switch
        isSelected={settings.notifyInsights}
        onChange={(notifyInsights) => {
          save({ notifyInsights });
        }}
      >
        {t('ai.notifyInsights')}
      </Switch>

      <strong>{t('ai.watchFor')}</strong>
      {INSIGHT_KINDS.map((kind) => (
        <Switch
          key={kind}
          isSelected={!settings.insightsOff.includes(kind)}
          onChange={(on) => {
            save({
              insightsOff: on
                ? settings.insightsOff.filter((k) => k !== kind)
                : [...settings.insightsOff, kind],
            });
          }}
        >
          {t(`ai.insight_${kind}`)}
        </Switch>
      ))}

      <div>
        <Button
          onPress={() => {
            void attempt(async () => {
              await unwrap(api.assistant.manage({ action: 'clear' }));
              await reload();
            });
          }}
        >
          {t('ai.clearChats')}
        </Button>
      </div>
    </section>
  );
}
