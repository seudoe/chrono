import type { UserConfig } from 'vite';
import type { InlineConfig } from 'vitest/node';

export declare const SOURCE_CONDITION: '@synqroy/source';
export declare const SECURITY_TEST_GLOB: string;

export interface SynqroyVitestOptions {
  /** Project name shown in Vitest output; use the package name. */
  readonly name: string;
  /** `jsdom` for React component tests. Default `node`. */
  readonly environment?: 'node' | 'jsdom';
  /** Coverage thresholds in percent. Default `{ lines: 85 }` (prompt 01 §7). */
  readonly thresholds?: {
    readonly lines?: number;
    readonly branches?: number;
    readonly functions?: number;
    readonly statements?: number;
  };
  readonly setupFiles?: string[];
  /** Extra globs (relative to the package) left out of coverage, for shells tested end to end. */
  readonly coverageExclude?: string[];
}

export declare function synqroyVitestConfig(
  options: SynqroyVitestOptions,
): UserConfig & { test: InlineConfig };
