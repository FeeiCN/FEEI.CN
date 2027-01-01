import type {PropVersionMetadata} from '@docusaurus/plugin-content-docs';
import registry from '@generated/registry';
import type {Item, NavigationIndex} from './model';

export async function loadVersion() {
  // Reuse the docs route chunk, including on pages outside the docs provider.
  const route = Object.values(registry).find(([, path]) =>
    /^@generated\/docusaurus-plugin-content-docs\/default\/p\/index-[\da-f]+\.json$/.test(path));
  if (!route) throw new Error('Missing docs route');
  const data = await route[0]() as {
    default?: {version: PropVersionMetadata}; version?: PropVersionMetadata;
    navigation?: NavigationIndex;
    prepareSidebar?: (name: string) => Promise<void> | void;
    recentLinks?: () => Promise<{default: Record<string, Item>}>;
  };
  const version = data.default?.version ?? data.version;
  if (!version) throw new Error('Missing docs version');
  return {version, navigation: data.navigation, prepareSidebar: data.prepareSidebar, recentLinks: data.recentLinks};
}
