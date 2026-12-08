import { afterEach, expect } from 'vitest';
import { page } from 'vitest/browser';

/**
 * Visual regression (prompt 03 §11.4): after each story's play function and axe check pass,
 * its rendered page is compared with the committed baseline for the project's theme × density
 * mode. A missing baseline is written and fails the run, so a new or changed picture is always
 * reviewed: `pnpm test:visual:update` rewrites the baselines after an intended change.
 *
 * Tolerance: anti-aliased pixels are ignored and up to 0.5% of pixels may differ, which absorbs
 * sub-pixel text rendering noise but not a moved border, a changed colour or a lost label.
 */
afterEach(async (ctx) => {
  if (ctx.task.result?.state === 'fail') return;
  const mode = /^stories:(\S+)/.exec(ctx.task.file.projectName ?? '')?.[1] ?? 'default';
  const name = `${ctx.task.name}-${mode}`.replace(/[^\w-]+/g, '-');
  await expect.element(page.elementLocator(document.body)).toMatchScreenshot(name, {
    screenshotOptions: { animations: 'disabled', caret: 'hide' },
    comparatorName: 'pixelmatch',
    comparatorOptions: { threshold: 0.1, allowedMismatchedPixelRatio: 0.005 },
  });
});
