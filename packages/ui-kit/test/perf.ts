/**
 * Long tasks (main-thread tasks over 50 ms) while `run` executes, for `perf` stories.
 *
 * Collects garbage first (the perf browser exposes `gc`, decision N28): building a 10 000-row
 * fixture leaves garbage whose collection otherwise lands, as one 60–110 ms pause, at a random
 * point of the measured interaction and makes the gate flaky. Users pay that cost once, when
 * the data loads; the gate measures the interaction.
 */
export async function longTasksDuring(run: () => Promise<void>): Promise<number[]> {
  (globalThis as { gc?: () => void }).gc?.();
  // Yield first: the task that ran the collection would itself be reported.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const longTasks: number[] = [];
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) longTasks.push(entry.duration);
  });
  observer.observe({ type: 'longtask' });
  try {
    await run();
  } finally {
    observer.disconnect();
  }
  return longTasks;
}
