/**
 * The extension store inside the app (prompt 12 §5). Everything a publisher or a reviewer wrote is
 * shown as plain text.
 */
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, InlineMessage, TextField } from '@chrono/ui-kit';
import type { ExtensionInfoDto, PendingInstallDto } from '../ipc/index.js';
import { api, unwrap } from './api.js';
import { attempt } from './actions.js';
import { t } from './i18n.js';
import { queryClient } from './queries.js';

export const KEY = ['store'] as const;

const card = {
  border: '1px solid var(--chrono-color-border, #8884)',
  borderRadius: 8,
  padding: 12,
  display: 'grid',
  gap: 6,
} as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;
const faint = { opacity: 0.7, fontSize: 13 } as const;
const text = { whiteSpace: 'pre-wrap', margin: 0, overflowWrap: 'anywhere' } as const;

export const facts = (x: {
  publisher: string;
  version: string;
  installs: number;
  rating: number | null;
  reviews: number;
}): string =>
  [
    x.publisher,
    x.version,
    t('store.installs', { count: x.installs }),
    x.rating === null
      ? t('store.noRating')
      : t('store.rating', { stars: x.rating, count: x.reviews }),
  ].join(' · ');

const stars = (n: number): string => '★'.repeat(n);

interface Props {
  readonly installed: readonly ExtensionInfoDto[];
  readonly onPending: (pending: PendingInstallDto) => void;
}

function ReviewForm(props: {
  readonly id: string;
  readonly mine: { stars: number; text: string } | undefined;
}): ReactNode {
  const [value, setValue] = useState(props.mine?.stars ?? 5);
  const [words, setWords] = useState(props.mine?.text ?? '');
  const send = (run: () => Promise<unknown>): void => {
    void attempt(async () => {
      await run();
      await queryClient.invalidateQueries({ queryKey: KEY });
    }, t('ext.failed'));
  };
  return (
    <div style={card}>
      <label style={row}>
        {t('store.stars')}
        <select
          value={value}
          onChange={(e) => {
            setValue(Number(e.target.value));
          }}
        >
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {stars(n)}
            </option>
          ))}
        </select>
      </label>
      <TextField label={t('store.reviewText')} value={words} onChange={setWords} maxLength={1000} />
      <div style={row}>
        <Button
          onPress={() => {
            send(() =>
              unwrap(api.extensions.storeReview({ id: props.id, stars: value, text: words })),
            );
          }}
        >
          {props.mine === undefined ? t('store.post') : t('store.change')}
        </Button>
        {props.mine !== undefined && (
          <Button
            variant="secondary"
            onPress={() => {
              send(() => unwrap(api.extensions.storeRemoveReview({ id: props.id })));
              setWords('');
            }}
          >
            {t('store.remove')}
          </Button>
        )}
      </div>
    </div>
  );
}

export function StoreDetail(
  props: Props & { readonly id: string; readonly quiet?: boolean },
): ReactNode {
  const detail = useQuery({
    queryKey: [...KEY, props.id],
    queryFn: () => unwrap(api.extensions.storeDetail({ id: props.id })),
    retry: false,
  });
  const x = detail.data;
  const here = props.installed.find((e) => e.id === props.id);
  const mine = x?.reviewList.find((r) => r.mine);
  const install = (): void => {
    void attempt(async () => {
      const r = await unwrap(api.extensions.storeInstall({ id: props.id }));
      props.onPending(r.pending);
    }, t('ext.failed'));
  };
  return (
    <section style={{ display: 'grid', gap: 10 }}>
      {detail.error !== null && props.quiet !== true && (
        <InlineMessage tone="danger">{detail.error.message}</InlineMessage>
      )}
      {x !== undefined && (
        <>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>{x.name}</h2>
            {here?.version === x.version ? (
              <span style={faint}>{t('store.upToDate')}</span>
            ) : (
              <Button onPress={install}>
                {here === undefined ? t('ext.install') : t('store.update', { version: x.version })}
              </Button>
            )}
          </div>
          <span style={faint}>{facts(x)}</span>
          <p style={text}>{x.description}</p>
          {x.readme !== '' && (
            <details open>
              <summary>{t('ext.readme')}</summary>
              <pre style={text}>{x.readme}</pre>
            </details>
          )}
          {x.changelog !== '' && (
            <details>
              <summary>{t('ext.changelog')}</summary>
              <pre style={text}>{x.changelog}</pre>
            </details>
          )}
          <h3 style={{ margin: 0, fontSize: 15 }}>{t('store.reviews')}</h3>
          {!x.own && <ReviewForm key={x.id} id={x.id} mine={mine} />}
          {x.reviewList.map((r, i) => (
            <div key={`${String(r.updatedAt)}-${String(i)}`} style={card}>
              <span style={faint}>{[stars(r.stars), r.author].join(' · ')}</span>
              <p style={text}>{r.text}</p>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
