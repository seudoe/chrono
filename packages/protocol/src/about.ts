/** What a manifest says about an extension, for its page (prompt 15 §7). */
import type { Manifest } from './manifest.js';

export interface ExtensionAbout {
  readonly required: readonly string[];
  readonly optional: readonly string[];
  readonly origins: readonly string[];
  readonly commands: readonly string[];
  readonly views: readonly { title: string; location: 'sidebar' | 'panel' | 'main' }[];
  readonly statusItems: number;
  readonly settings: readonly string[];
  readonly categories: readonly string[];
  readonly license: string | null;
  readonly repository: string | null;
}

export function aboutOf(m: Manifest): ExtensionAbout {
  const settings = Object.entries(m.contributes.settings?.properties ?? {});
  return {
    required: m.capabilities.required,
    optional: m.capabilities.optional,
    origins: m.network.origins,
    commands: m.contributes.commands.map((c) => c.title),
    views: m.contributes.views.map((v) => ({ title: v.title, location: v.location })),
    statusItems: m.contributes.statusBar.length,
    settings: settings.map(([key, p]) => (typeof p.title === 'string' ? p.title : key)),
    categories: m.categories ?? [],
    license: m.license ?? null,
    repository: m.repository ?? null,
  };
}
