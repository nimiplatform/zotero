import { useEffect, useMemo, useRef, useState } from 'react';
import { createZotId, generateCiteKey, importReferencesAuto } from '@/core/bibtex';
import {
  collectTagSummaries,
  countCollectionItems,
  filterAndSortReferences,
} from '@/core/citations';
import { loadLibrary, saveLibrary } from '@/core/storage';
import type {
  ZotCitationStyle,
  ZotCollection,
  ZotCollectionScope,
  ZotItemType,
  ZotLibrary,
  ZotReference,
  ZotSortDirection,
  ZotSortField,
  ZotThemeMode,
} from '@/core/types';
import { attachZoteroReferencesIntegrationProvider } from '@/nimi/references-provider';
import { attachPassiveNimiLifecycle, type RequireRuntimeFn } from '@/nimi/runtime';
import { AiLibrarianDrawer } from '@/components/AiLibrarianDrawer';
import { BibliographyBar } from '@/components/BibliographyBar';
import { CollectionsSidebar } from '@/components/CollectionsSidebar';
import { ImportExportModal } from '@/components/ImportExportModal';
import { InspectorPane, type InspectorTab } from '@/components/InspectorPane';
import { ReferencesTable } from '@/components/ReferencesTable';
import { TopToolbar } from '@/components/TopToolbar';

export interface AppProps {
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

function resolveEffectiveDark(mode: ZotThemeMode): boolean {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return false;
}

export function App({ requireRuntimeFn }: AppProps = {}) {
  const [library, setLibrary] = useState<ZotLibrary>(() => loadLibrary());
  const [collectionScope, setCollectionScope] = useState<ZotCollectionScope>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [itemTypeFilter, setItemTypeFilter] = useState<ZotItemType | 'all'>('all');
  const [sortField, setSortField] = useState<ZotSortField>('year');
  const [sortDirection, setSortDirection] = useState<ZotSortDirection>('desc');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('info');
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [importExportMode, setImportExportMode] = useState<'import' | 'export' | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [systemDark, setSystemDark] = useState<boolean>(() => resolveEffectiveDark('auto'));

  const libraryRef = useRef(library);
  libraryRef.current = library;

  // Persist locally on every library change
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

  // Passive Nimi lifecycle & cross-app integration provider (`io.github.nimiplatform.zotero.references.v1`)
  useEffect(() => {
    const detachLifecycle = attachPassiveNimiLifecycle();
    const detachIntegration = attachZoteroReferencesIntegrationProvider({
      store: {
        readLibrary: () => libraryRef.current,
      },
    });
    return () => {
      detachIntegration();
      detachLifecycle();
    };
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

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
        searchQuery={searchQuery}
        itemTypeFilter={itemTypeFilter}
        theme={library.theme}
        onSearchChange={setSearchQuery}
        onItemTypeFilterChange={setItemTypeFilter}
        onNewReference={handleNewReference}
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
            selectedId={selectedItem?.id ?? null}
            sortField={sortField}
            sortDirection={sortDirection}
            onSelect={setSelectedItemId}
            onSort={handleSort}
            onToggleStar={handleToggleStar}
            onDropImportText={handleDropImportText}
            onResetFilters={handleResetFilters}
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
          onTabChange={setInspectorTab}
          onUpdateItem={handleUpdateItem}
          onDeleteItem={handleDeleteItem}
          onSetTagColor={handleSetTagColor}
        />
      </div>

      {/* Transient non-intrusive toast for import/save confirmations */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md border border-[var(--zot-border-strong)] bg-[var(--zot-surface)] px-3.5 py-2 text-xs font-medium text-[var(--zot-text)] shadow-lg"
        >
          {toastMessage}
        </div>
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
        requireRuntimeFn={requireRuntimeFn}
        onSaveReference={handleSaveAiReference}
        onClose={() => setAiDrawerOpen(false)}
      />
    </div>
  );
}
