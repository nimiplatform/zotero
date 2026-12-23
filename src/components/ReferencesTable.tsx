import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Database,
  FileCode2,
  FileText,
  Globe,
  GraduationCap,
  Highlighter,
  Paperclip,
  Presentation,
  Star,
  StickyNote,
  Upload,
} from 'lucide-react';
import { formatCreatorColumn } from '@/core/citations';
import {
  ZOT_ITEM_TYPE_LABELS,
  type ZotItemType,
  type ZotReference,
  type ZotSortDirection,
  type ZotSortField,
} from '@/core/types';

export interface ReferencesTableProps {
  readonly items: readonly ZotReference[];
  readonly totalItemsCount: number;
  readonly selectedId: string | null;
  readonly sortField: ZotSortField;
  readonly sortDirection: ZotSortDirection;
  readonly onSelect: (id: string) => void;
  readonly onSort: (field: ZotSortField) => void;
  readonly onToggleStar: (id: string) => void;
  readonly onDropImportText: (rawText: string, fileName?: string) => void;
  readonly onResetFilters: () => void;
  readonly onOpenConnection: () => void;
  readonly onOpenImport: () => void;
}

export function ItemTypeIcon({
  itemType,
  className = 'h-3.5 w-3.5',
}: {
  readonly itemType: ZotItemType;
  readonly className?: string;
}) {
  switch (itemType) {
    case 'journalArticle':
      return <FileText className={`${className} text-sky-600 dark:text-sky-400`} />;
    case 'conferencePaper':
      return <Presentation className={`${className} text-indigo-600 dark:text-indigo-400`} />;
    case 'book':
      return <BookOpen className={`${className} text-emerald-600 dark:text-emerald-400`} />;
    case 'preprint':
      return <FileCode2 className={`${className} text-amber-600 dark:text-amber-400`} />;
    case 'thesis':
      return <GraduationCap className={`${className} text-purple-600 dark:text-purple-400`} />;
    case 'webpage':
      return <Globe className={`${className} text-teal-600 dark:text-teal-400`} />;
  }
}

export function ReferencesTable({
  items,
  totalItemsCount,
  selectedId,
  sortField,
  sortDirection,
  onSelect,
  onSort,
  onToggleStar,
  onDropImportText,
  onResetFilters,
  onOpenConnection,
  onOpenImport,
}: ReferencesTableProps) {
  const [dragActive, setDragActive] = useState(false);

  const renderSortIcon = (field: ZotSortField) => {
    if (sortField !== field) return null;
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 inline ml-0.5 text-[var(--zot-accent)]" />
    ) : (
      <ArrowDown className="h-3 w-3 inline ml-0.5 text-[var(--zot-accent)]" />
    );
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void file.text().then((content) => onDropImportText(content, file.name));
      return;
    }
    const text = e.dataTransfer.getData('text/plain');
    if (text.trim()) {
      onDropImportText(text);
    }
  };

  return (
    <div
      className="relative flex-1 overflow-auto bg-[var(--zot-surface)]"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={handleDrop}
    >
      {dragActive && (
        <div className="pointer-events-none absolute inset-2 z-20 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-[var(--zot-accent)] bg-[var(--zot-surface)]/95 text-center">
          <Upload className="mb-2 h-7 w-7 text-[var(--zot-accent)]" />
          <p className="text-sm font-semibold text-[var(--zot-text)]">
            Drop BibTeX (.bib), CSL-JSON (.json), or RIS (.ris) file
          </p>
          <p className="text-xs text-[var(--zot-muted)]">
            References will be parsed cleanly into the active collection
          </p>
        </div>
      )}

      {items.length === 0 ? (
        <div
          data-testid="zot-empty-state"
          className="flex h-full flex-col items-center justify-center p-8 text-center"
        >
          {totalItemsCount === 0 ? (
            <>
              <Database className="mb-3 h-8 w-8 text-[var(--zot-accent)]" />
              <p className="text-sm font-semibold text-[var(--zot-text)]">
                Connect your real Zotero library or import BibTeX / CSL-JSON / RIS
              </p>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--zot-muted)]">
                Connect directly to <strong>Zotero 7 Desktop Local API</strong> (
                <code className="font-mono">127.0.0.1:23119</code>) or{' '}
                <strong>Zotero Web API v3</strong> (<code className="font-mono">api.zotero.org</code>
                ) to browse real collections, notes, and PDF attachments — or drop a{' '}
                <code className="font-mono">.bib</code>, <code className="font-mono">.json</code>,
                or <code className="font-mono">.ris</code> file here for offline work.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  data-testid="zot-empty-connect-btn"
                  onClick={onOpenConnection}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[var(--zot-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--zot-accent-hover)] cursor-pointer"
                >
                  <Database className="h-3.5 w-3.5" />
                  <span>Connect Zotero Service</span>
                </button>
                <button
                  type="button"
                  data-testid="zot-empty-import-btn"
                  onClick={onOpenImport}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface-subtle)] px-3.5 py-2 text-xs font-medium text-[var(--zot-text)] hover:bg-[var(--zot-surface-hover)] cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import BibTeX / CSL-JSON / RIS</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-[var(--zot-text-secondary)]">
                No references match the current collection, tag, or search filter.
              </p>
              <p className="mt-1 text-xs text-[var(--zot-muted)]">
                Drop a <code>.bib</code>, <code>.ris</code>, or CSL-JSON file here, or reset filters.
              </p>
              <button
                type="button"
                onClick={onResetFilters}
                className="mt-3 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--zot-text)] hover:bg-[var(--zot-surface-hover)] cursor-pointer"
              >
                Reset Filters
              </button>
            </>
          )}
        </div>
      ) : (
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10 border-b border-[var(--zot-border)] bg-[var(--zot-sidebar)] text-[11px] font-semibold text-[var(--zot-text-secondary)]">
            <tr>
              <th className="w-7 px-2 py-2" aria-label="Favorite" />
              <th className="py-2 pr-3">
                <button
                  type="button"
                  onClick={() => onSort('title')}
                  className="inline-flex items-center hover:text-[var(--zot-text)] cursor-pointer"
                >
                  Title {renderSortIcon('title')}
                </button>
              </th>
              <th className="w-36 py-2 pr-3">
                <button
                  type="button"
                  onClick={() => onSort('creator')}
                  className="inline-flex items-center hover:text-[var(--zot-text)] cursor-pointer"
                >
                  Creator {renderSortIcon('creator')}
                </button>
              </th>
              <th className="w-16 py-2 pr-3">
                <button
                  type="button"
                  onClick={() => onSort('year')}
                  className="inline-flex items-center hover:text-[var(--zot-text)] cursor-pointer"
                >
                  Year {renderSortIcon('year')}
                </button>
              </th>
              <th className="hidden xl:table-cell w-32 py-2 pr-3">
                <button
                  type="button"
                  onClick={() => onSort('itemType')}
                  className="inline-flex items-center hover:text-[var(--zot-text)] cursor-pointer"
                >
                  Type {renderSortIcon('itemType')}
                </button>
              </th>
              <th className="hidden md:table-cell w-44 py-2 pr-3">
                <button
                  type="button"
                  onClick={() => onSort('venue')}
                  className="inline-flex items-center hover:text-[var(--zot-text)] cursor-pointer"
                >
                  Venue {renderSortIcon('venue')}
                </button>
              </th>
              <th className="w-14 py-2 pr-2 text-right" title="Notes and highlight annotations">
                Meta
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              const isSelected = item.id === selectedId;
              return (
                <tr
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className={`border-b border-[var(--zot-border)]/60 transition cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--zot-row-selected)]'
                      : idx % 2 === 1
                        ? 'bg-[var(--zot-row-alt)] hover:bg-[var(--zot-surface-hover)]/70'
                        : 'bg-[var(--zot-surface)] hover:bg-[var(--zot-surface-hover)]/70'
                  }`}
                >
                  <td className="px-2 py-2 align-middle">
                    <button
                      type="button"
                      aria-label={item.starred ? 'Unstar reference' : 'Star reference'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleStar(item.id);
                      }}
                      className="text-[var(--zot-muted)] hover:text-amber-500 cursor-pointer"
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          item.starred ? 'fill-amber-400 text-amber-500' : ''
                        }`}
                      />
                    </button>
                  </td>
                  <td className="py-2 pr-3 align-middle">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="mt-0.5 shrink-0" title={ZOT_ITEM_TYPE_LABELS[item.itemType]}>
                        <ItemTypeIcon itemType={item.itemType} />
                      </span>
                      <span
                        className={`line-clamp-2 leading-snug ${
                          isSelected
                            ? 'font-semibold text-[var(--zot-text)]'
                            : 'font-medium text-[var(--zot-text)]'
                        }`}
                      >
                        {item.title}
                      </span>
                    </div>
                  </td>
                  <td className="py-2 pr-3 align-middle text-[var(--zot-text-secondary)] truncate max-w-[150px]">
                    {formatCreatorColumn(item.creators)}
                  </td>
                  <td className="py-2 pr-3 align-middle tabular-nums text-[var(--zot-text-secondary)]">
                    {item.year ?? '—'}
                  </td>
                  <td className="hidden xl:table-cell py-2 pr-3 align-middle text-[var(--zot-muted)]">
                    {ZOT_ITEM_TYPE_LABELS[item.itemType]}
                  </td>
                  <td className="hidden md:table-cell py-2 pr-3 align-middle text-[var(--zot-muted)] truncate max-w-[180px]">
                    {item.venue || '—'}
                  </td>
                  <td className="py-2 pr-2 align-middle text-right">
                    <div className="inline-flex items-center justify-end gap-1.5 text-[10px] text-[var(--zot-muted)]">
                      {(item.attachments?.length ?? 0) > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5"
                          title={`${item.attachments?.length} attachment(s)`}
                        >
                          <Paperclip className="h-3 w-3 text-sky-600 dark:text-sky-400" />
                          {item.attachments?.length}
                        </span>
                      )}
                      {item.notes.length > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5"
                          title={`${item.notes.length} reading note(s)`}
                        >
                          <StickyNote className="h-3 w-3 text-amber-600 dark:text-amber-400" />
                          {item.notes.length}
                        </span>
                      )}
                      {item.annotations.length > 0 && (
                        <span
                          className="inline-flex items-center gap-0.5"
                          title={`${item.annotations.length} highlight annotation(s)`}
                        >
                          <Highlighter className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          {item.annotations.length}
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
