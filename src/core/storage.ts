import type { ZotCitationStyle, ZotLibrary, ZotThemeMode } from './types';

export const ZOTERO_STORAGE_KEY = 'zotero.nimi.offline.v2';

const VALID_STYLES = new Set<ZotCitationStyle>(['apa', 'ieee', 'chicago', 'mla', 'bibtex']);
const VALID_THEMES = new Set<ZotThemeMode>(['auto', 'light', 'dark']);

/**
 * Honest empty initial library — ZERO fake mock papers masquerading as a connected Zotero library.
 * Users either connect to Zotero 7 Desktop Local API (`127.0.0.1:23119`), Zotero Web API v3
 * (`api.zotero.org`), or import real BibTeX / CSL-JSON / RIS files for offline local workflows.
 */
export function createEmptyLibrary(): ZotLibrary {
  return {
    version: 1,
    source: 'offline-local',
    libraryVersion: null,
    collections: [],
    items: [],
    tagColors: {},
    citationStyle: 'apa',
    theme: 'auto',
  };
}

export function loadLibrary(): ZotLibrary {
  const empty = createEmptyLibrary();
  if (typeof window === 'undefined' || !window.localStorage) {
    return empty;
  }
  try {
    const raw = window.localStorage.getItem(ZOTERO_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<ZotLibrary>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.items) ||
      !Array.isArray(parsed.collections)
    ) {
      return empty;
    }
    return {
      version: 1,
      source: 'offline-local',
      libraryVersion: null,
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
    return empty;
  }
}

/**
 * Persists ONLY offline-local guest library references and UI preferences.
 * Privacy boundary: NEVER persists remote-synced Zotero Web/Local API library items
 * or API credentials into unencrypted browser `localStorage`.
 */
export function saveLibrary(library: ZotLibrary): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (library.source && library.source !== 'offline-local') {
      // Preserve existing offline guest items on disk; only update non-sensitive UI style/theme
      const existing = loadLibrary();
      window.localStorage.setItem(
        ZOTERO_STORAGE_KEY,
        JSON.stringify({
          ...existing,
          citationStyle: library.citationStyle,
          theme: library.theme,
        }),
      );
      return;
    }
    window.localStorage.setItem(
      ZOTERO_STORAGE_KEY,
      JSON.stringify({
        ...library,
        source: 'offline-local',
        libraryVersion: null,
      }),
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}
