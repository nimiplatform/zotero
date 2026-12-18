import {
  getNimiShell,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { serializeBibTeX, serializeCSLJson } from '@/core/bibtex';
import {
  filterAndSortReferences,
  formatBibliography,
  formatCreatorColumn,
} from '@/core/citations';
import { loadLibrary } from '@/core/storage';
import type { ZotCitationStyle, ZotItemType, ZotLibrary, ZotReference } from '@/core/types';

export const ZOTERO_REFERENCES_INTEGRATION_ID = 'io.github.nimiplatform.zotero.references.v1';
export const ZOTERO_REFERENCES_DISPLAY_NAME = 'Zotero · Scholarly References';
export const ZOTERO_REFERENCES_LIST_OP = 'references.list';
export const ZOTERO_REFERENCES_EXPORT_BIBTEX_OP = 'references.export_bibtex';

export interface ReferencesListInput {
  readonly collectionId?: string;
  readonly tag?: string;
  readonly itemType?: ZotItemType;
  readonly query?: string;
  readonly limit?: number;
}

export interface ReferenceSummaryRecord {
  readonly id: string;
  readonly citeKey: string;
  readonly itemType: ZotItemType;
  readonly title: string;
  readonly creatorSummary: string;
  readonly year: number | null;
  readonly venue: string;
  readonly doi?: string;
  readonly arxivId?: string;
  readonly tags: readonly string[];
  readonly collectionIds: readonly string[];
  readonly noteCount: number;
  readonly annotationCount: number;
}

export interface ReferencesListOutput {
  readonly totalItems: number;
  readonly collectionCount: number;
  readonly references: readonly ReferenceSummaryRecord[];
}

export interface ReferencesExportBibtexInput {
  readonly itemIds?: readonly string[];
  readonly citeKeys?: readonly string[];
  readonly collectionId?: string;
  readonly tag?: string;
  readonly query?: string;
  readonly style?: ZotCitationStyle | 'csl-json';
}

export interface ReferencesExportBibtexOutput {
  readonly style: ZotCitationStyle | 'csl-json';
  readonly count: number;
  readonly citeKeys: readonly string[];
  readonly bibtex: string;
  readonly formatted: string;
}

export interface ZoteroReferencesStoreBridge {
  readonly readLibrary: () => ZotLibrary;
}

const REFERENCES_LIST_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    collectionId: { type: 'string', maxLength: 64 },
    tag: { type: 'string', maxLength: 64 },
    itemType: {
      type: 'string',
      enum: ['journalArticle', 'conferencePaper', 'book', 'preprint', 'thesis', 'webpage'],
    },
    query: { type: 'string', maxLength: 160 },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  },
});

const REFERENCE_SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    citeKey: { type: 'string' },
    itemType: { type: 'string' },
    title: { type: 'string' },
    creatorSummary: { type: 'string' },
    year: { type: ['integer', 'null'] },
    venue: { type: 'string' },
    doi: { type: 'string' },
    arxivId: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    collectionIds: { type: 'array', items: { type: 'string' } },
    noteCount: { type: 'integer' },
    annotationCount: { type: 'integer' },
  },
  required: [
    'id',
    'citeKey',
    'itemType',
    'title',
    'creatorSummary',
    'year',
    'venue',
    'tags',
    'collectionIds',
    'noteCount',
    'annotationCount',
  ],
};

const REFERENCES_LIST_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    totalItems: { type: 'integer' },
    collectionCount: { type: 'integer' },
    references: { type: 'array', items: REFERENCE_SUMMARY_SCHEMA },
  },
  required: ['totalItems', 'collectionCount', 'references'],
});

const REFERENCES_EXPORT_BIBTEX_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    itemIds: { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 100 },
    citeKeys: { type: 'array', items: { type: 'string', maxLength: 80 }, maxItems: 100 },
    collectionId: { type: 'string', maxLength: 64 },
    tag: { type: 'string', maxLength: 64 },
    query: { type: 'string', maxLength: 160 },
    style: {
      type: 'string',
      enum: ['bibtex', 'apa', 'ieee', 'chicago', 'mla', 'csl-json'],
    },
  },
});

const REFERENCES_EXPORT_BIBTEX_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    style: { type: 'string' },
    count: { type: 'integer' },
    citeKeys: { type: 'array', items: { type: 'string' } },
    bibtex: { type: 'string' },
    formatted: { type: 'string' },
  },
  required: ['style', 'count', 'citeKeys', 'bibtex', 'formatted'],
});

export const ZOTERO_REFERENCES_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: ZOTERO_REFERENCES_LIST_OP,
      displayName: 'List Zotero scholarly references',
      description:
        'List references from the local Zotero library with optional filters by collection, tag, item type, or full-text search query.',
      inputSchemaJson: REFERENCES_LIST_INPUT_SCHEMA,
      outputSchemaJson: REFERENCES_LIST_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: ZOTERO_REFERENCES_EXPORT_BIBTEX_OP,
      displayName: 'Export Zotero references as BibTeX or formatted citations',
      description:
        'Export selected or filtered Zotero references as BibTeX (.bib) and optional APA 7th, IEEE, Chicago, MLA 9th, or CSL-JSON output.',
      inputSchemaJson: REFERENCES_EXPORT_BIBTEX_INPUT_SCHEMA,
      outputSchemaJson: REFERENCES_EXPORT_BIBTEX_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

function resolveCollectionScope(library: ZotLibrary, rawCollectionId?: string): string {
  const needle = rawCollectionId?.trim().toLowerCase();
  if (!needle || needle === 'all') return 'all';
  if (needle === 'unfiled' || needle === 'starred') return needle;
  const matched = library.collections.find(
    (c) => c.id.toLowerCase() === needle || c.name.toLowerCase() === needle,
  );
  return matched ? matched.id : rawCollectionId!.trim();
}

function toReferenceSummary(item: ZotReference): ReferenceSummaryRecord {
  return {
    id: item.id,
    citeKey: item.citeKey,
    itemType: item.itemType,
    title: item.title,
    creatorSummary: formatCreatorColumn(item.creators),
    year: item.year,
    venue: item.venue,
    ...(item.doi ? { doi: item.doi } : {}),
    ...(item.arxivId ? { arxivId: item.arxivId } : {}),
    tags: [...item.tags],
    collectionIds: [...item.collectionIds],
    noteCount: item.notes.length,
    annotationCount: item.annotations.length,
  };
}

export function selectReferencesListSnapshot(
  library: ZotLibrary,
  input: ReferencesListInput = {},
): ReferencesListOutput {
  const limit =
    typeof input.limit === 'number' && Number.isFinite(input.limit)
      ? Math.max(1, Math.min(100, Math.floor(input.limit)))
      : 50;

  const filtered = filterAndSortReferences(library.items, library.collections, {
    collectionScope: resolveCollectionScope(library, input.collectionId),
    selectedTags: input.tag?.trim() ? [input.tag.trim()] : [],
    searchQuery: input.query?.trim() ?? '',
    itemType: input.itemType ?? 'all',
    sortField: 'year',
    sortDirection: 'desc',
  });

  return {
    totalItems: library.items.length,
    collectionCount: library.collections.length,
    references: filtered.slice(0, limit).map(toReferenceSummary),
  };
}

const VALID_EXPORT_STYLES = new Set<ZotCitationStyle | 'csl-json'>([
  'bibtex',
  'apa',
  'ieee',
  'chicago',
  'mla',
  'csl-json',
]);

export function selectReferencesBibtexExport(
  library: ZotLibrary,
  input: ReferencesExportBibtexInput = {},
): ReferencesExportBibtexOutput {
  const style: ZotCitationStyle | 'csl-json' =
    input.style && VALID_EXPORT_STYLES.has(input.style) ? input.style : 'bibtex';

  let candidates: readonly ZotReference[];

  const idSet = new Set((input.itemIds ?? []).map((id) => id.trim()).filter(Boolean));
  const keySet = new Set(
    (input.citeKeys ?? []).map((k) => k.trim().toLowerCase()).filter(Boolean),
  );

  if (idSet.size > 0 || keySet.size > 0) {
    candidates = library.items.filter(
      (item) => idSet.has(item.id) || keySet.has(item.citeKey.toLowerCase()),
    );
  } else {
    candidates = filterAndSortReferences(library.items, library.collections, {
      collectionScope: resolveCollectionScope(library, input.collectionId),
      selectedTags: input.tag?.trim() ? [input.tag.trim()] : [],
      searchQuery: input.query?.trim() ?? '',
      itemType: 'all',
      sortField: 'year',
      sortDirection: 'desc',
    });
  }

  const bibtex = serializeBibTeX(candidates);
  const formatted =
    style === 'bibtex'
      ? bibtex
      : style === 'csl-json'
        ? serializeCSLJson(candidates)
        : formatBibliography(candidates, style);

  return {
    style,
    count: candidates.length,
    citeKeys: candidates.map((item) => item.citeKey),
    bibtex,
    formatted,
  };
}

export function createDefaultZoteroReferencesStore(): ZoteroReferencesStoreBridge {
  return {
    readLibrary: () => loadLibrary(),
  };
}

export function dispatchZoteroReferencesOperation(
  store: ZoteroReferencesStoreBridge,
  operation: string,
  inputJson: string,
): unknown {
  let parsed: unknown = {};
  if (inputJson && inputJson.trim()) {
    try {
      parsed = JSON.parse(inputJson);
    } catch {
      throw new Error('ZOTERO_INVALID_INPUT');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('ZOTERO_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === ZOTERO_REFERENCES_LIST_OP) {
    return selectReferencesListSnapshot(store.readLibrary(), {
      collectionId: typeof obj.collectionId === 'string' ? obj.collectionId : undefined,
      tag: typeof obj.tag === 'string' ? obj.tag : undefined,
      itemType: typeof obj.itemType === 'string' ? (obj.itemType as ZotItemType) : undefined,
      query: typeof obj.query === 'string' ? obj.query : undefined,
      limit: typeof obj.limit === 'number' ? obj.limit : undefined,
    });
  }

  if (operation === ZOTERO_REFERENCES_EXPORT_BIBTEX_OP) {
    return selectReferencesBibtexExport(store.readLibrary(), {
      itemIds: Array.isArray(obj.itemIds)
        ? obj.itemIds.filter((v): v is string => typeof v === 'string')
        : undefined,
      citeKeys: Array.isArray(obj.citeKeys)
        ? obj.citeKeys.filter((v): v is string => typeof v === 'string')
        : undefined,
      collectionId: typeof obj.collectionId === 'string' ? obj.collectionId : undefined,
      tag: typeof obj.tag === 'string' ? obj.tag : undefined,
      query: typeof obj.query === 'string' ? obj.query : undefined,
      style:
        typeof obj.style === 'string'
          ? (obj.style as ZotCitationStyle | 'csl-json')
          : undefined,
    });
  }

  throw new Error('ZOTERO_UNSUPPORTED_OPERATION');
}

export async function serveZoteroReferencesIntegrationScope(
  provider: NimiAppIntegrationProvider,
  store: ZoteroReferencesStoreBridge,
  signal: AbortSignal,
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: ZOTERO_REFERENCES_INTEGRATION_ID,
    displayName: ZOTERO_REFERENCES_DISPLAY_NAME,
    skill:
      'List scholarly references from the local Zotero library by collection, tag, type, or search query, and export BibTeX or formatted APA/IEEE/Chicago/MLA/CSL-JSON bibliographies.',
    operations: [...ZOTERO_REFERENCES_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('ZOTERO_TARGET_MISMATCH');
          }
          const payload = dispatchZoteroReferencesOperation(
            store,
            call.operation,
            call.inputJson,
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^ZOTERO_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'ZOTERO_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Resolves the integration provider directly from `scope.client.integration`
 * without importing runtime code from `@nimiplatform/sdk/app`.
 */
export function resolveIntegrationProviderFromScope(
  scope: NimiAppScope,
): NimiAppIntegrationProvider | null {
  const candidate = (
    scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
  ).integration;
  if (
    candidate &&
    typeof candidate.registerProvider === 'function' &&
    typeof candidate.unregisterProvider === 'function' &&
    typeof candidate.pollProvider === 'function' &&
    typeof candidate.completeProvider === 'function'
  ) {
    return candidate as NimiAppIntegrationProvider;
  }
  return null;
}

/**
 * On-demand runtime helper for integration operations.
 * Intentionally omits `action` when calling `requireNimiRuntime` per Nimi integration contract.
 */
export async function requestZoteroIntegrationRuntime(
  options: {
    readonly feature?: string;
    readonly silent?: boolean;
    readonly signal?: AbortSignal;
    readonly requireRuntimeFn?: (
      opts?: NimiRequireRuntimeOptions,
    ) => Promise<NimiRequireRuntimeResult>;
  } = {},
): Promise<NimiRequireRuntimeResult> {
  const requireFn = options.requireRuntimeFn ?? requireNimiRuntime;
  return requireFn({
    feature: options.feature ?? 'Zotero References Integration',
    ...(options.silent !== undefined ? { silent: options.silent } : {}),
    ...(options.signal ? { signal: options.signal } : {}),
  });
}

/**
 * Passively attaches to `<nimi-shell>` and serves `io.github.nimiplatform.zotero.references.v1`
 * whenever a connected Runtime scope exposes `scope.client.integration`.
 */
export function attachZoteroReferencesIntegrationProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly store?: ZoteroReferencesStoreBridge;
  } = {},
): () => void {
  const store = options.store ?? createDefaultZoteroReferencesStore();

  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const provider = resolveIntegrationProviderFromScope(scope);
    if (!provider) return;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveZoteroReferencesIntegrationScope(provider, store, controller.signal)
      .catch(() => undefined)
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
