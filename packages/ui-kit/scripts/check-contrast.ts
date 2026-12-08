/**
 * Contrast gate (prompt 03 §2.4, §11.5): measures every pair in tokens/pairs.ts, in every theme
 * variant, after compositing translucent layers over their real background, against WCAG 2.2 AA.
 * Exits 1 on any failure. `--all` also prints passing pairs.
 *
 * Usage: node scripts/check-contrast.ts [--all]
 */
import { composite, contrastRatio } from '../tokens/color.ts';
import { MIN_RATIO, THEME_VARIANTS, contrastPairs } from '../tokens/pairs.ts';

const showAll = process.argv.includes('--all');
let failures = 0;
let total = 0;
for (const variant of THEME_VARIANTS) {
  for (const pair of contrastPairs(variant)) {
    total += 1;
    const [first, ...rest] = pair.bg;
    if (!first) throw new Error(`${pair.name}: empty background stack`);
    const bg = rest.reduce((under, layer) => composite(layer, under), first);
    const ratio = contrastRatio(pair.fg, bg);
    // Thresholds are not rounded: 4.49 fails 4.5 (UI-guide §10).
    const ok = ratio >= MIN_RATIO[pair.kind];
    if (!ok) failures += 1;
    if (!ok || showAll) {
      console.log(
        `${ok ? 'ok  ' : 'FAIL'} ${variant.padEnd(20)} ${ratio.toFixed(2).padStart(5)}:1 (min ${String(MIN_RATIO[pair.kind])}) ${pair.name}`,
      );
    }
  }
}
console.log(`\n${String(total - failures)}/${String(total)} pairs meet WCAG 2.2 AA.`);
process.exitCode = failures > 0 ? 1 : 0;
