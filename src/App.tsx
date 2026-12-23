import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createZotId, generateCiteKey, importReferencesAuto } from '@/core/bibtex';
import {
  collectTagSummaries,
  countCollectionItems,
  filterAndSortReferences,
} from '@/core/citations';
import { loadLibrary, saveLibrary } from '@/core/storage';
import type {
  ZotAttachment,
  ZotCitationStyle,
  ZotCollection,
  ZotCollectionScope,
  ZotItemType,
  ZotLibrary,
  ZotNote,
  ZotReference,
  ZotSortDirection,
  ZotSortField,
  ZotThemeMode,
} from '@/core/types';
import {
  createZoteroChildNote,
  establishZoteroEndpoint,
  fetchZoteroAttachmentFile,
  getZoteroElectronHost,
  patchZoteroItem,
  scrubZoteroSecrets,
  syncZoteroLibrary,
  type ZoteroApiMode,
  type ZoteroEndpointConfig,
} from '@/core/zotero-api';
import { attachZoteroReferencesIntegrationProvider } from '@/nimi/references-provider';
import {
  createPassiveNimiLifecycleController,
  getAccountEpoch,
  type NimiShellElement,
  type RequireRuntimeFn,
} from '@/nimi/runtime';
import { AiLibrarianDrawer } from '@/components/AiLibrarianDrawer';
import { BibliographyBar } from '@/components/BibliographyBar';
import { CollectionsSidebar } from '@/components/CollectionsSidebar';
import { ImportExportModal } from '@/components/ImportExportModal';
import { InspectorPane, type InspectorTab } from '@/components/InspectorPane';
import { ReferencesTable } from '@/components/ReferencesTable';
import { TopToolbar } from '@/components/TopToolbar';
import { ZoteroConnectionModal } from '@/components/ZoteroConnectionModal';

export interface AppProps {
  readonly initialLibrary?: ZotLibrary;
  readonly requireRuntimeFn?: RequireRuntimeFn;
  readonly shell?: NimiShellElement | null;
  readonly fetchImpl?: typeof fetch;
}

function resolveEffectiveDark(mode: ZotThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function App({
  initialLibrary,
  requireRuntimeFn,
  shell,
  fetchImpl,
}: AppProps = {}) {
  const [library, setLibrary] = useState<ZotLibrary>(
    () => initialLibrary ?? loadLibrary(),
  );
  const [collectionScope, setCollectionScope] = useState<ZotCollectionScope>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [itemTypeFilter, setItemTypeFilter] = useState<ZotItemType | 'all'>('all');
  const [sortField, setSortField] = useState<ZotSortField>('year');
  const [sortDirection, setSortDirection] = useState<ZotSortDirection>('desc');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('info');
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiResetNonce, setAiResetNonce] = useState(0);
  const [importExportMode, setImportExportMode] = useState<'import' | 'export' | null>(null);
  const [connectionModalOpen, setConnectionModalOpen] = useState(false);
  const [activeEndpoint, setActiveEndpoint] = useState<ZoteroEndpointConfig | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [systemDark, setSystemDark] = useState<boolean>(() => resolveEffectiveDark('auto'));

  const libraryRef = useRef(library);
  libraryRef.current = library;
  const activeEndpointRef = useRef<ZoteroEndpointConfig | null>(activeEndpoint);
  activeEndpointRef.current = activeEndpoint;
  const syncAbortRef = useRef<AbortController | null>(null);

  // Persist offline-local library only (never persists remote Zotero API data or API keys)
  useEffect(() => {
    saveLibrary(library);
  }, [library]);

  // Sync surface_tone: auto with OS theme & user override
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    setSystemDark(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const isDark = library.theme === 'dark' || (library.theme === 'auto' && systemDark);

  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  }, [isDark]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const performSync = useCallback(
    async (endpoint: ZoteroEndpointConfig, closeModalOnSuccess = false) => {
      syncAbortRef.current?.abort();
      const controller = new AbortController();
      syncAbortRef.current = controller;
      const epoch = getAccountEpoch();

      setSyncing(true);
      setConnectionError(null);
      try {
        const synced = await syncZoteroLibrary(endpoint, { signal: controller.signal });
        if (controller.signal.aborted || epoch !== getAccountEpoch()) {
          return;
        }
        setActiveEndpoint(endpoint);
        setLibrary((prev) => ({
          ...prev,
          source: endpoint.mode === 'local' ? 'zotero-local-api' : 'zotero-web-api',
          libraryVersion: synced.libraryVersion,
          collections: synced.collections,
          items: synced.items,
        }));
        setCollectionScope('all');
        setSelectedTags([]);
        setSelectedItemId(synced.items[0]?.id ?? null);
        if (closeModalOnSuccess) {
          setConnectionModalOpen(false);
        }
        showToast(
          `Synced ${synced.items.length} item${synced.items.length === 1 ? '' : 's'} & ${synced.collections.length} collection${synced.collections.length === 1 ? '' : 's'} from Zotero.`,
        );
      } catch (error) {
        if (controller.signal.aborted || epoch !== getAccountEpoch()) {
          return;
        }
        const safeMsg = scrubZoteroSecrets(
          error instanceof Error ? error.message : String(error),
          endpoint.apiKey,
        );
        setConnectionError(safeMsg);
      } finally {
        if (syncAbortRef.current === controller) {
          syncAbortRef.current = null;
        }
        setSyncing(false);
      }
    },
    [showToast],
  );

  // Restore saved Electron safeStorage connection if available on desktop launch
  useEffect(() => {
    const host = getZoteroElectronHost();
    if (!host) return;
    let cancelled = false;
    const epoch = getAccountEpoch();
    void host
      .getConnection()
      .then((saved) => {
        if (cancelled || !saved || epoch !== getAccountEpoch()) return;
        const endpoint: ZoteroEndpointConfig = {
          mode: saved.mode,
          baseUrl: saved.baseUrl,
          fetchBaseUrl: saved.proxyBaseUrl,
          userId: saved.userId,
          apiKey: null,
          connectionId: saved.connectionId,
          sessionOnly: saved.sessionOnly,
          fetchImpl,
        };
        void performSync(endpoint, false);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [fetchImpl, performSync]);

  // Hard-cut App Shell 0.28.0 lifecycle & cross-app references provider
  useEffect(() => {
    const lifecycle = createPassiveNimiLifecycleController({
      shell,
      onAbortInFlightWork: () => {
        syncAbortRef.current?.abort();
        syncAbortRef.current = null;
      },
      onAccountSessionCleared: () => {
        syncAbortRef.current?.abort();
        syncAbortRef.current = null;
        setActiveEndpoint(null);
        setConnectionError(null);
        setSyncing(false);
        setAiResetNonce((n) => n + 1);
        const host = getZoteroElectronHost();
        if (host) {
          void host.disconnect().catch(() => undefined);
        }
        // Clear private remote-synced Zotero collections/items/notes/attachments immediately;
        // preserve offline guest BibTeX/CSL-JSON works safely on device.
        setLibrary((prev) =>
          prev.source && prev.source !== 'offline-local' ? loadLibrary() : prev,
        );
      },
    });
    const detachIntegration = attachZoteroReferencesIntegrationProvider({
      shell,
      store: {
        readLibrary: () => libraryRef.current,
      },
    });
    return () => {
      detachIntegration();
      lifecycle.dispose();
      syncAbortRef.current?.abort();
    };
  }, [shell]);

  const collectionCounts = useMemo(
    () => countCollectionItems(library.items, library.collections),
    [library.items, library.collections],
  );

  const tagSummaries = useMemo(
    () => collectTagSummaries(library.items, library.tagColors),
    [library.items, library.tagColors],
  );

  const visibleItems = useMemo(
    () =>
      filterAndSortReferences(library.items, library.collections, {
        collectionScope,
        selectedTags,
        searchQuery,
        itemType: itemTypeFilter,
        sortField,
        sortDirection,
      }),
    [
      library.items,
      library.collections,
      collectionScope,
      selectedTags,
      searchQuery,
      itemTypeFilter,
      sortField,
      sortDirection,
    ],
  );

  const selectedItem = useMemo(
    () =>
      library.items.find((item) => item.id === selectedItemId) ?? visibleItems[0] ?? null,
    [library.items, selectedItemId, visibleItems],
  );

  const activeCollectionObj = useMemo(
    () => library.collections.find((c) => c.id === collectionScope) ?? null,
    [library.collections, collectionScope],
  );

  const activeCollectionName =
    activeCollectionObj?.name ??
    (collectionScope === 'starred'
      ? 'Starred'
      : collectionScope === 'unfiled'
        ? 'Unfiled Items'
        : 'All Items');

  const handleConnectZotero = async (payload: {
    readonly mode: ZoteroApiMode;
    readonly baseUrl: string;
    readonly userId: string;
    readonly apiKey: string;
  }) => {
    syncAbortRef.current?.abort();
    const controller = new AbortController();
    syncAbortRef.current = controller;
    const epoch = getAccountEpoch();

    setSyncing(true);
    setConnectionError(null);
    try {
      const { endpoint } = await establishZoteroEndpoint({
        mode: payload.mode,
        baseUrl: payload.baseUrl,
        userId: payload.userId,
        apiKey: payload.apiKey,
        signal: controller.signal,
        fetchImpl,
      });
      if (controller.signal.aborted || epoch !== getAccountEpoch()) {
        return;
      }
      await performSync(endpoint, true);
    } catch (error) {
      if (controller.signal.aborted || epoch !== getAccountEpoch()) {
        return;
      }
      const safeMsg = scrubZoteroSecrets(
        error instanceof Error ? error.message : String(error),
        payload.apiKey,
      );
      setConnectionError(safeMsg);
      setSyncing(false);
    }
  };

  const handleDisconnectZotero = async () => {
    syncAbortRef.current?.abort();
    syncAbortRef.current = null;
    setActiveEndpoint(null);
    setConnectionError(null);
    setSyncing(false);
    const host = getZoteroElectronHost();
    if (host) {
      await host.disconnect().catch(() => undefined);
    }
    setLibrary(loadLibrary());
    setCollectionScope('all');
    setSelectedTags([]);
    setSelectedItemId(null);
    setConnectionModalOpen(false);
    showToast('Disconnected Zotero service and cleared session credentials.');
  };

  const handleInspectAttachment = async (itemId: string, attachment: ZotAttachment) => {
    const endpoint = activeEndpointRef.current;
    if (!endpoint) {
      showToast('Connect to Zotero Local API or Web API v3 to inspect attachment files.');
      return;
    }
    const epoch = getAccountEpoch();
    try {
      const inspected = await fetchZoteroAttachmentFile(endpoint, attachment);
      if (epoch !== getAccountEpoch()) return;
      setLibrary((prev) => ({
        ...prev,
        items: prev.items.map((item) => {
          if (item.id !== itemId) return item;
          return {
            ...item,
            attachments: (item.attachments ?? []).map((att) =>
              att.zoteroKey === attachment.zoteroKey
                ? {
                    ...att,
                    contentType: inspected.contentType,
                    sizeBytes: inspected.sizeBytes,
                    pdfHeaderValid: inspected.pdfHeaderValid,
                    pdfVersion: inspected.pdfVersion,
                    textExcerpt: inspected.textExcerpt,
                  }
                : att,
            ),
          };
        }),
      }));
      showToast(`Inspected ${inspected.filename} (${inspected.sizeBytes} bytes).`);
    } catch (error) {
      showToast(
        scrubZoteroSecrets(
          error instanceof Error ? error.message : 'Failed to inspect attachment.',
          endpoint.apiKey,
        ),
      );
    }
  };

  const handlePushNoteToZotero = async (item: ZotReference, note: ZotNote) => {
    const endpoint = activeEndpointRef.current;
    if (!endpoint || endpoint.mode !== 'web' || !item.zoteroKey) {
      showToast('Connect via Zotero Web API v3 to push notes back.');
      return;
    }
    const epoch = getAccountEpoch();
    try {
      if (note.zoteroKey && typeof note.zoteroVersion === 'number') {
        const { nextVersion } = await patchZoteroItem(endpoint, {
          itemKey: note.zoteroKey,
          expectedVersion: note.zoteroVersion,
          patch: {
            note: `<p><strong>${note.title}</strong></p><p>${note.content}</p>`,
          },
        });
        if (epoch !== getAccountEpoch()) return;
        setLibrary((prev) => ({
          ...prev,
          libraryVersion: nextVersion ?? prev.libraryVersion,
          items: prev.items.map((ref) =>
            ref.id === item.id
              ? {
                  ...ref,
                  notes: ref.notes.map((n) =>
                    n.id === note.id
                      ? { ...n, zoteroVersion: nextVersion ?? (n.zoteroVersion ?? 0) + 1 }
                      : n,
                  ),
                }
              : ref,
          ),
        }));
        showToast(`Updated note "${note.title}" in Zotero Web API.`);
      } else {
        const created = await createZoteroChildNote(endpoint, {
          parentItemKey: item.zoteroKey,
          title: note.title,
          content: note.content,
          expectedLibraryVersion: libraryRef.current.libraryVersion,
        });
        if (epoch !== getAccountEpoch()) return;
        setLibrary((prev) => ({
          ...prev,
          libraryVersion: created.libraryVersion ?? prev.libraryVersion,
          items: prev.items.map((ref) =>
            ref.id === item.id
              ? {
                  ...ref,
                  notes: ref.notes.map((n) => (n.id === note.id ? created.note : n)),
                }
              : ref,
          ),
        }));
        showToast(`Saved note "${note.title}" to Zotero Web API (${created.note.zoteroKey}).`);
      }
    } catch (error) {
      showToast(
        scrubZoteroSecrets(
          error instanceof Error ? error.message : 'Failed to sync note to Zotero.',
          endpoint.apiKey,
        ),
      );
    }
  };

  const handleSort = (field: ZotSortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'year' || field === 'dateAdded' ? 'desc' : 'asc');
    }
  };

  const handleToggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handleCreateCollection = (name: string, parentId: string | null) => {
    const col: ZotCollection = {
      id: createZotId('col'),
      name,
      parentId,
      createdAt: new Date().toISOString(),
    };
    setLibrary((prev) => ({
      ...prev,
      collections: [...prev.collections, col],
    }));
    setCollectionScope(col.id);
  };

  const handleNewReference = (itemType: ZotItemType) => {
    const now = new Date().toISOString();
    const title = 'Untitled Scholarly Reference';
    const year = new Date().getUTCFullYear();
    const newRef: ZotReference = {
      id: createZotId('ref'),
      citeKey: generateCiteKey([], year, title),
      itemType,
      title,
      creators: [{ firstName: '', lastName: '', role: 'author' }],
      year,
      venue: '',
      abstractNote: '',
      collectionIds: activeCollectionObj ? [activeCollectionObj.id] : [],
      tags: [],
      notes: [],
      attachments: [],
      annotations: [],
      starred: false,
      dateAdded: now,
      dateModified: now,
    };
    setLibrary((prev) => ({
      ...prev,
      items: [newRef, ...prev.items],
    }));
    setSelectedItemId(newRef.id);
    setInspectorTab('info');
  };

  const handleUpdateItem = (id: string, patch: Partial<ZotReference>) => {
    setLibrary((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const handleDeleteItem = (id: string) => {
    setLibrary((prev) => {
      const remaining = prev.items.filter((item) => item.id !== id);
      if (selectedItemId === id) {
        setSelectedItemId(remaining[0]?.id ?? null);
      }
      return { ...prev, items: remaining };
    });
  };

  const handleToggleStar = (id: string) => {
    setLibrary((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === id ? { ...item, starred: !item.starred } : item,
      ),
    }));
  };

  const handleSetTagColor = (tag: string, color: string) => {
    setLibrary((prev) => ({
      ...prev,
      tagColors: { ...prev.tagColors, [tag]: color },
    }));
  };

  const handleStyleChange = (citationStyle: ZotCitationStyle) => {
    setLibrary((prev) => ({ ...prev, citationStyle }));
  };

  const handleCycleTheme = () => {
    setLibrary((prev) => {
      const next: ZotThemeMode =
        prev.theme === 'auto' ? 'dark' : prev.theme === 'dark' ? 'light' : 'auto';
      return { ...prev, theme: next };
    });
  };

  const handleImportItems = (imported: readonly ZotReference[]) => {
    if (imported.length === 0) return;
    setLibrary((prev) => ({
      ...prev,
      items: [...imported, ...prev.items],
    }));
    setSelectedItemId(imported[0]!.id);
    showToast(`Imported ${imported.length} reference${imported.length === 1 ? '' : 's'}.`);
  };

  const handleDropImportText = (rawText: string, fileName?: string) => {
    const parsed = importReferencesAuto(rawText, {
      collectionIds: activeCollectionObj ? [activeCollectionObj.id] : [],
    });
    if (parsed.items.length > 0) {
      handleImportItems(parsed.items);
    } else {
      showToast(
        fileName
          ? `Could not parse references from ${fileName}.`
          : parsed.warnings[0] ?? 'Unsupported dropped citation payload.',
      );
    }
  };

  const handleSaveAiReference = (reference: ZotReference) => {
    setLibrary((prev) => ({
      ...prev,
      items: [reference, ...prev.items],
    }));
    setSelectedItemId(reference.id);
    setInspectorTab(reference.notes.length > 0 ? 'notes' : 'info');
    showToast(`Saved "${reference.title}" to library.`);
  };

  const handleResetFilters = () => {
    setCollectionScope('all');
    setSelectedTags([]);
    setSearchQuery('');
    setItemTypeFilter('all');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--zot-bg)] text-[var(--zot-text)]">
      <TopToolbar
        totalItems={library.items.length}
        visibleItems={visibleItems.length}
        librarySource={library.source ?? 'offline-local'}
        searchQuery={searchQuery}
        itemTypeFilter={itemTypeFilter}
        theme={library.theme}
        onSearchChange={setSearchQuery}
        onItemTypeFilterChange={setItemTypeFilter}
        onNewReference={handleNewReference}
        onOpenConnection={() => setConnectionModalOpen(true)}
        onOpenImport={() => setImportExportMode('import')}
        onOpenExport={() => setImportExportMode('export')}
        onCycleTheme={handleCycleTheme}
        onOpenAiDrawer={() => setAiDrawerOpen(true)}
      />

      {/* Classic Zotero 3-Pane Scholarly Workstation */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <CollectionsSidebar
          collections={library.collections}
          collectionCounts={collectionCounts}
          activeScope={collectionScope}
          tags={tagSummaries}
          selectedTags={selectedTags}
          onSelectScope={setCollectionScope}
          onToggleTag={handleToggleTag}
          onClearTags={() => setSelectedTags([])}
          onCreateCollection={handleCreateCollection}
        />

        <main className="flex flex-1 min-w-0 flex-col overflow-hidden">
          <ReferencesTable
            items={visibleItems}
            totalItemsCount={library.items.length}
            selectedId={selectedItem?.id ?? null}
            sortField={sortField}
            sortDirection={sortDirection}
            onSelect={setSelectedItemId}
            onSort={handleSort}
            onToggleStar={handleToggleStar}
            onDropImportText={handleDropImportText}
            onResetFilters={handleResetFilters}
            onOpenConnection={() => setConnectionModalOpen(true)}
            onOpenImport={() => setImportExportMode('import')}
          />

          <BibliographyBar
            style={library.citationStyle}
            selectedItem={selectedItem}
            visibleItems={visibleItems}
            onStyleChange={handleStyleChange}
          />
        </main>

        <InspectorPane
          item={selectedItem}
          collections={library.collections}
          tagColors={library.tagColors}
          activeTab={inspectorTab}
          isDark={isDark}
          canPushRemoteNotes={activeEndpoint?.mode === 'web'}
          onTabChange={setInspectorTab}
          onUpdateItem={handleUpdateItem}
          onDeleteItem={handleDeleteItem}
          onSetTagColor={handleSetTagColor}
          onInspectAttachment={handleInspectAttachment}
          onPushNoteToZotero={handlePushNoteToZotero}
        />
      </div>

      {toastMessage && (
        <div
          role="status"
          data-testid="zot-toast"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md border border-[var(--zot-border-strong)] bg-[var(--zot-surface)] px-3.5 py-2 text-xs font-medium text-[var(--zot-text)] shadow-lg"
        >
          {toastMessage}
        </div>
      )}

      {connectionModalOpen && (
        <ZoteroConnectionModal
          activeEndpoint={activeEndpoint}
          libraryVersion={library.libraryVersion ?? null}
          syncing={syncing}
          connectionError={connectionError}
          onConnect={handleConnectZotero}
          onSyncNow={() => activeEndpoint && void performSync(activeEndpoint, false)}
          onDisconnect={handleDisconnectZotero}
          onClose={() => setConnectionModalOpen(false)}
        />
      )}

      {importExportMode && (
        <ImportExportModal
          initialMode={importExportMode}
          collections={library.collections}
          activeCollectionId={activeCollectionObj?.id ?? null}
          selectedItem={selectedItem}
          visibleItems={visibleItems}
          allItems={library.items}
          citationStyle={library.citationStyle}
          onImportItems={handleImportItems}
          onClose={() => setImportExportMode(null)}
        />
      )}

      <AiLibrarianDrawer
        open={aiDrawerOpen}
        activeCollectionName={activeCollectionName}
        activeCollectionId={activeCollectionObj?.id ?? null}
        groundedReferences={visibleItems.length > 0 ? visibleItems : library.items}
        activeApiKey={activeEndpoint?.apiKey ?? null}
        resetNonce={aiResetNonce}
        requireRuntimeFn={requireRuntimeFn}
        onSaveReference={handleSaveAiReference}
        onClose={() => setAiDrawerOpen(false)}
      />
    </div>
  );
}
