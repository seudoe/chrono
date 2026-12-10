/** Only in a development window: what the extension is doing, and ways to make life hard for it. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@chrono/ui-kit';
import type { DevEntryDto, DevPanelDto, DevRequest } from '../shared/ipc/index.js';
import { api, unwrap } from './api.js';
import { attempt } from './actions.js';
import { t } from './i18n.js';

const KEEP = 500;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;
const cell = { padding: '2px 8px', textAlign: 'left', verticalAlign: 'top' } as const;
const code = { fontFamily: 'monospace', fontSize: 12, wordBreak: 'break-all' } as const;

const clock = (at: number): string => new Date(at).toLocaleTimeString();

export default function DevPanel(): ReactNode {
  const [panel, setPanel] = useState<DevPanelDto>();
  const [entries, setEntries] = useState<DevEntryDto[]>([]);
  const [failedOnly, setFailedOnly] = useState(false);
  const [useMocks, setUseMocks] = useState(false);
  const last = useRef(0);

  const send = useCallback(async (change: Omit<DevRequest, 'since'> = {}): Promise<void> => {
    const since = last.current;
    const { panel: next } = await unwrap(api.extensions.dev({ since, ...change }));
    if (next === null) return;
    setPanel(next);
    // Another call may have got here first with the same entries.
    const fresh = next.entries.filter((e) => e.seq > last.current);
    last.current = fresh.at(-1)?.seq ?? last.current;
    if (change.clear === true) setEntries(fresh);
    else if (fresh.length > 0) setEntries((old) => [...old, ...fresh].slice(-KEEP));
  }, []);

  useEffect(() => {
    void send();
    const timer = window.setInterval(() => void send(), 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [send]);

  const act = (change: Omit<DevRequest, 'since'>): void => {
    void attempt(() => send(change), t('dev.failed'));
  };

  if (panel === undefined) return null;
  const shown = (failedOnly ? entries.filter((e) => e.outcome !== 'ok') : entries).toReversed();

  return (
    <section style={{ padding: 16, overflow: 'auto', display: 'grid', gap: 16 }}>
      <h1>{t('dev.title')}</h1>

      {panel.extensions.map((x) => (
        <div key={x.id} style={row}>
          <strong>{x.id}</strong>
          <span>{x.version}</span>
          <Button
            onPress={() => {
              act({ reload: x.id });
            }}
          >
            {t('dev.reload')}
          </Button>
          <Button
            onPress={() => {
              act({ inspect: x.id });
            }}
          >
            {t('dev.inspect')}
          </Button>
          {x.jobs.map((jobId) => (
            <Button
              key={jobId}
              onPress={() => {
                act({ runJob: { id: x.id, jobId } });
              }}
            >
              {t('dev.runJob', { job: jobId })}
            </Button>
          ))}
        </div>
      ))}

      <fieldset style={row}>
        <legend>{t('dev.network')}</legend>
        <label>
          <input
            type="checkbox"
            checked={panel.network.offline}
            onChange={(e) => {
              act({ offline: e.target.checked });
            }}
          />{' '}
          {t('dev.offline')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={useMocks}
            onChange={(e) => {
              setUseMocks(e.target.checked);
              act({ useMocks: e.target.checked });
            }}
          />{' '}
          {t('dev.mocks', { count: panel.network.mocks })}
        </label>
        <label>
          {t('dev.delay')}{' '}
          <select
            value={panel.network.delayMs}
            onChange={(e) => {
              act({ delayMs: Number(e.target.value) });
            }}
          >
            {[0, 500, 3000, 30_000].map((ms) => (
              <option key={ms} value={ms}>
                {t('dev.ms', { ms })}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <p>{t('dev.permissions')}</p>

      {panel.warnings.map((warning) => (
        <p key={warning} role="alert">
          {warning}
        </p>
      ))}

      <div style={row}>
        <h2>{t('dev.log')}</h2>
        <label>
          <input
            type="checkbox"
            checked={failedOnly}
            onChange={(e) => {
              setFailedOnly(e.target.checked);
            }}
          />{' '}
          {t('dev.failedOnly')}
        </label>
        <Button
          onPress={() => {
            void attempt(
              () => navigator.clipboard.writeText(JSON.stringify(entries, null, 2)),
              t('dev.failed'),
            );
          }}
        >
          {t('dev.copy')}
        </Button>
        <Button
          onPress={() => {
            act({ clear: true });
          }}
        >
          {t('dev.clear')}
        </Button>
      </div>
      <table style={{ borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {['dev.time', 'dev.what', 'dev.result', 'dev.detail'].map((key) => (
              <th key={key} style={cell}>
                {t(key as 'dev.time')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.slice(0, 200).map((e) => (
            <tr key={e.seq}>
              <td style={cell}>{clock(e.at)}</td>
              <td style={{ ...cell, ...code }}>{e.method}</td>
              <td style={cell}>{e.code ?? e.outcome}</td>
              <td style={{ ...cell, ...code }}>{e.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
