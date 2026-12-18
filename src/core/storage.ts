import { createSeedLibrary } from './seed';
import type { ZotCitationStyle, ZotLibrary, ZotThemeMode } from './types';

export const ZOTERO_STORAGE_KEY = 'zotero.nimi.library.v1';

const VALID_STYLES = new Set<ZotCitationStyle>(['apa', 'ieee', 'chicago', 'mla', 'bibtex']);
const VALID_THEMES = new Set<ZotThemeMode>(['auto', 'light', 'dark']);

export function loadLibrary(): ZotLibrary {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createSeedLibrary();
  }
  try {
    const raw = window.localStorage.getItem(ZOTERO_STORAGE_KEY);
    if (!raw) return createSeedLibrary();
    const parsed = JSON.parse(raw) as Partial<ZotLibrary>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.items) ||
      !Array.isArray(parsed.collections)
    ) {
      return createSeedLibrary();
    }
    return {
      version: 1,
      collections: parsed.collections,
      items: parsed.items,
      tagColors:
        parsed.tagColors && typeof parsed.tagColors === 'object' ? parsed.tagColors : {},
      citationStyle:
        parsed.citationStyle && VALID_STYLES.has(parsed.citationStyle)
          ? parsed.citationStyle
          : 'apa',
      theme: parsed.theme && VALID_THEMES.has(parsed.theme) ? parsed.theme : 'auto',
    };
  } catch {
    return createSeedLibrary();
  }
}

export function saveLibrary(library: ZotLibrary): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(ZOTERO_STORAGE_KEY, JSON.stringify(library));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
