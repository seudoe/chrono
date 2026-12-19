/** Ratings from the store (prompt 12 §5). What a reviewer wrote is shown as plain text. */
import { useState, type ReactNode } from 'react';
import { Button, TextField } from '@synqroy/ui-kit';
import type { MarketDetail } from '@synqroy/api-client';
import { api, unwrap } from './api.js';
import { attempt } from './actions.js';
import { t } from './i18n.js';
import { queryClient } from './queries.js';

export const KEY = ['store'] as const;

const card = {
  border: '1px solid var(--synqroy-color-border, #8884)',
  borderRadius: 8,
  padding: 12,
  display: 'grid',
  gap: 6,
} as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;
const faint = { opacity: 0.7, fontSize: 13 } as const;
const text = { whiteSpace: 'pre-wrap', margin: 0, overflowWrap: 'anywhere' } as const;

const stars = (n: number): string => '★'.repeat(n);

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

export function Reviews({ detail }: { readonly detail: MarketDetail }): ReactNode {
  const mine = detail.reviewList.find((r) => r.mine);
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 17 }}>{t('store.reviews')}</h2>
      {!detail.own && <ReviewForm key={detail.id} id={detail.id} mine={mine} />}
      {detail.reviewList.map((r, i) => (
        <div key={`${String(r.updatedAt)}-${String(i)}`} style={card}>
          <span style={faint}>{[stars(r.stars), r.author].join(' · ')}</span>
          <p style={text}>{r.text}</p>
        </div>
      ))}
    </div>
  );
}
