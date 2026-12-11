/** The frozen screen with a box to drag, things to black out, and one button that sends. */
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Button } from '@chrono/ui-kit';
import type { Box, CaptureBridge, OverlayInit } from '../../shared/capture.js';
import { t } from '../i18n.js';

const MIN_EDGE = 16;
const WHOLE: Box = { x: 0, y: 0, width: 1, height: 1 };

interface Point {
  readonly x: number;
  readonly y: number;
}

const clamp = (n: number): number => Math.min(1, Math.max(0, n));

/** The box between two points, or grown from the first one when `centred`. */
function between(from: Point, to: Point, centred: boolean): Box {
  const other = centred ? { x: 2 * from.x - to.x, y: 2 * from.y - to.y } : from;
  const x = clamp(Math.min(other.x, to.x));
  const y = clamp(Math.min(other.y, to.y));
  return {
    x,
    y,
    width: clamp(Math.max(other.x, to.x)) - x,
    height: clamp(Math.max(other.y, to.y)) - y,
  };
}

const place = (box: Box): Record<string, string> => ({
  position: 'absolute',
  left: `${String(box.x * 100)}%`,
  top: `${String(box.y * 100)}%`,
  width: `${String(box.width * 100)}%`,
  height: `${String(box.height * 100)}%`,
});

export function Overlay({
  bridge,
  init,
}: {
  readonly bridge: CaptureBridge;
  readonly init: OverlayInit;
}): ReactNode {
  const [area, setArea] = useState<Box | undefined>(init.mode === 'preview' ? WHOLE : undefined);
  const [redactions, setRedactions] = useState<readonly Box[]>([]);
  const [redacting, setRedacting] = useState(false);
  const [instruction, setInstruction] = useState('');
  const [drag, setDrag] = useState<{ from: Point; box: Box }>();
  const surface = useRef<HTMLDivElement>(null);

  const bigEnough =
    area !== undefined &&
    area.width * init.width >= MIN_EDGE &&
    area.height * init.height >= MIN_EDGE;

  const send = (box: Box): void => {
    void bridge.done({
      kind: 'send',
      area: box,
      redactions: [...redactions],
      ...(instruction.trim() === '' ? {} : { instruction: instruction.trim() }),
    });
  };
  const cancel = (): void => {
    void bridge.done({ kind: 'cancel' });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const typing = e.target instanceof HTMLInputElement;
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
      } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (area !== undefined && bigEnough) send(area);
      } else if (!typing && e.key === 'z' && (e.ctrlKey || e.metaKey)) {
        setRedactions((all) => all.slice(0, -1));
      } else if (!typing && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        setArea((box) => {
          const b = box ?? { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
          return {
            ...b,
            x: Math.min(1 - b.width, clamp(b.x + dx / init.width)),
            y: Math.min(1 - b.height, clamp(b.y + dy / init.height)),
          };
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  });

  const point = (e: PointerEvent): Point => {
    const rect = surface.current?.getBoundingClientRect();
    return rect === undefined
      ? { x: 0, y: 0 }
      : {
          x: clamp((e.clientX - rect.left) / rect.width),
          y: clamp((e.clientY - rect.top) / rect.height),
        };
  };

  const shown = drag !== undefined && !redacting ? drag.box : area;
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#000',
        display: 'grid',
        placeItems: 'center',
        userSelect: 'none',
        overflow: 'hidden',
      }}
    >
      <div
        ref={surface}
        aria-label={t('capture.area')}
        role="application"
        style={{
          position: 'relative',
          cursor: 'crosshair',
          touchAction: 'none',
          overflow: 'hidden',
          // As large as fits, keeping the picture's shape, so fractions match its pixels.
          width: `min(100vw, ${String((100 * init.width) / init.height)}vh)`,
          aspectRatio: `${String(init.width)} / ${String(init.height)}`,
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const from = point(e);
          setDrag({ from, box: { ...from, width: 0, height: 0 } });
        }}
        onPointerMove={(e) => {
          if (drag !== undefined) {
            setDrag({ from: drag.from, box: between(drag.from, point(e), e.altKey) });
          }
        }}
        onPointerUp={() => {
          if (drag === undefined) return;
          const { box } = drag;
          setDrag(undefined);
          if (box.width * init.width < 2 || box.height * init.height < 2) return;
          if (redacting) setRedactions((all) => [...all, box]);
          else setArea(box);
        }}
      >
        <img
          src={init.image}
          alt=""
          draggable={false}
          style={{ width: '100%', height: '100%', display: 'block' }}
          onLoad={() => {
            void bridge.ready();
          }}
        />
        {shown === undefined ? (
          <div style={{ position: 'absolute', inset: 0, background: 'rgb(0 0 0 / 35%)' }} />
        ) : (
          <div
            style={{
              ...place(shown),
              outline: '1px solid #fff',
              boxShadow: '0 0 0 100vmax rgb(0 0 0 / 45%)',
            }}
          />
        )}
        {[...redactions, ...(drag !== undefined && redacting ? [drag.box] : [])].map((box, i) => (
          <div key={i} style={{ ...place(box), background: '#000' }} />
        ))}
      </div>
      <div
        style={{
          position: 'fixed',
          insetBlockEnd: 24,
          display: 'grid',
          gap: 8,
          justifyItems: 'center',
          padding: 12,
          borderRadius: 10,
          background: '#1b1e23',
          color: '#f2f4f7',
          fontSize: 13,
          maxInlineSize: 'calc(100vw - 32px)',
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button
            variant={redacting ? 'primary' : 'secondary'}
            onPress={() => {
              setRedacting(!redacting);
            }}
          >
            {redacting ? t('capture.redacting') : t('capture.redact')}
          </Button>
          <Button
            variant="secondary"
            isDisabled={redactions.length === 0}
            onPress={() => {
              setRedactions((all) => all.slice(0, -1));
            }}
          >
            {t('capture.undoRedact')}
          </Button>
          <input
            aria-label={t('capture.instruction')}
            placeholder={t('capture.instruction')}
            value={instruction}
            maxLength={500}
            onChange={(e) => {
              setInstruction(e.target.value);
            }}
            style={{ minInlineSize: 220, padding: '4px 8px', borderRadius: 6 }}
          />
          <Button
            variant="secondary"
            onPress={() => {
              send(WHOLE);
            }}
          >
            {t('capture.whole')}
          </Button>
          <Button
            variant="primary"
            isDisabled={!bigEnough}
            onPress={() => {
              if (area !== undefined) send(area);
            }}
          >
            {t('capture.send')}
          </Button>
          <Button variant="secondary" onPress={cancel}>
            {t('capture.cancel')}
          </Button>
        </div>
        <div style={{ opacity: 0.8, textAlign: 'center' }}>
          {t('capture.privacy', { provider: init.provider ?? t('capture.server') })}
        </div>
        <div style={{ opacity: 0.6 }}>
          {shown === undefined
            ? t('capture.hint')
            : t('capture.size', {
                width: String(Math.round(shown.width * init.width)),
                height: String(Math.round(shown.height * init.height)),
              })}
        </div>
      </div>
    </div>
  );
}
