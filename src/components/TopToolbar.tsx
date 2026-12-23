import {
  Database,
  Download,
  Monitor,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import {
  ZOT_ITEM_TYPE_LABELS,
  ZOT_ITEM_TYPES,
  type ZotItemType,
  type ZotLibrarySource,
  type ZotThemeMode,
} from '@/core/types';
import { ZoteroLogo } from './ZoteroLogo';

export interface TopToolbarProps {
  readonly totalItems: number;
  readonly visibleItems: number;
  readonly librarySource: ZotLibrarySource;
  readonly searchQuery: string;
  readonly itemTypeFilter: ZotItemType | 'all';
  readonly theme: ZotThemeMode;
  readonly onSearchChange: (value: string) => void;
  readonly onItemTypeFilterChange: (value: ZotItemType | 'all') => void;
  readonly onNewReference: (itemType: ZotItemType) => void;
  readonly onOpenConnection: () => void;
  readonly onOpenImport: () => void;
  readonly onOpenExport: () => void;
  readonly onCycleTheme: () => void;
  readonly onOpenAiDrawer: () => void;
}

export function TopToolbar({
  totalItems,
  visibleItems,
  librarySource,
  searchQuery,
  itemTypeFilter,
  theme,
  onSearchChange,
  onItemTypeFilterChange,
  onNewReference,
  onOpenConnection,
  onOpenImport,
  onOpenExport,
  onCycleTheme,
  onOpenAiDrawer,
}: TopToolbarProps) {
  const themeLabel =
    theme === 'auto' ? 'Theme: Auto' : theme === 'dark' ? 'Theme: Dark' : 'Theme: Light';
  const sourceLabel =
    librarySource === 'zotero-local-api'
      ? 'Local API'
      : librarySource === 'zotero-web-api'
        ? 'Web API v3'
        : 'Connect Zotero';

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--zot-border)] bg-[var(--zot-surface)] px-3">
      {/* Brand + Item Count */}
      <div className="flex items-center gap-2.5 min-w-0">
        <ZoteroLogo />
        <span
          className="inline-flex items-center gap-1 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--zot-text-secondary)]"
          title={`Showing ${visibleItems} of ${totalItems} references in library`}
        >
          <span data-testid="zot-item-count" className="font-semibold text-[var(--zot-text)]">
            {totalItems}
          </span>
          <span className="hidden sm:inline">items</span>
        </span>
      </div>

      {/* Primary scholarly actions + Full-text search */}
      <div className="flex flex-1 items-center justify-center gap-2 max-w-3xl">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="zot-connect-btn"
            onClick={onOpenConnection}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
              librarySource !== 'offline-local'
                ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-[var(--zot-border)] bg-[var(--zot-surface)] text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
            }`}
            title="Connect Zotero 7 Desktop Local API or Zotero Web API v3"
          >
            <Database className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{sourceLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => onNewReference('journalArticle')}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--zot-accent)] px-2.5 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-[var(--zot-accent-hover)] cursor-pointer"
            title="Create new scholarly reference"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden md:inline">New Item</span>
          </button>

          <button
            type="button"
            onClick={onOpenImport}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--zot-text-secondary)] transition hover:bg-[var(--zot-surface-hover)] cursor-pointer"
            title="Import BibTeX (.bib), CSL-JSON (.json), or RIS (.ris)"
          >
            <Upload className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Import</span>
          </button>

          <button
            type="button"
            onClick={onOpenExport}
            className="inline-flex items-center gap-1 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--zot-text-secondary)] transition hover:bg-[var(--zot-surface-hover)] cursor-pointer"
            title="Export references as BibTeX, CSL-JSON, RIS, or bibliography"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Export</span>
          </button>
        </div>

        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--zot-muted)]" />
          <input
            type="search"
            aria-label="Search references"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search title, creator, DOI, notes, highlights…"
            className="w-full rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] py-1.5 pl-8 pr-7 text-xs text-[var(--zot-text)] placeholder:text-[var(--zot-muted)] focus:border-[var(--zot-accent)] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onSearchChange('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--zot-muted)] hover:text-[var(--zot-text)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <select
          aria-label="Filter by item type"
          value={itemTypeFilter}
          onChange={(e) => onItemTypeFilterChange(e.target.value as ZotItemType | 'all')}
          className="hidden sm:block rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1.5 text-xs text-[var(--zot-text-secondary)] focus:border-[var(--zot-accent)] focus:outline-none"
        >
          <option value="all">All Types</option>
          {ZOT_ITEM_TYPES.map((type) => (
            <option key={type} value={type}>
              {ZOT_ITEM_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </div>

      {/* Right controls: Theme toggle & on-demand AI Research Librarian */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onCycleTheme}
          title={themeLabel}
          aria-label={themeLabel}
          className="inline-flex items-center justify-center rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface)] p-1.5 text-[var(--zot-text-secondary)] transition hover:bg-[var(--zot-surface-hover)] cursor-pointer"
        >
          {theme === 'dark' ? (
            <Moon className="h-3.5 w-3.5" />
          ) : theme === 'light' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Monitor className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          data-testid="zot-open-ai-btn"
          onClick={onOpenAiDrawer}
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--zot-accent)]/40 bg-[var(--zot-accent-soft)] px-2.5 py-1.5 text-xs font-medium text-[var(--zot-accent)] transition hover:bg-[var(--zot-accent)] hover:text-white cursor-pointer"
          title="Open on-demand AI Research Librarian"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>AI Librarian</span>
        </button>
      </div>
    </header>
  );
}
