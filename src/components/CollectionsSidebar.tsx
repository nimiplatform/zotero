import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Inbox,
  Library,
  Star,
  Tag,
  X,
} from 'lucide-react';
import type { ZotTagSummary } from '@/core/citations';
import type { ZotCollection, ZotCollectionScope } from '@/core/types';

export interface CollectionsSidebarProps {
  readonly collections: readonly ZotCollection[];
  readonly collectionCounts: Readonly<Record<string, number>>;
  readonly activeScope: ZotCollectionScope;
  readonly tags: readonly ZotTagSummary[];
  readonly selectedTags: readonly string[];
  readonly onSelectScope: (scope: ZotCollectionScope) => void;
  readonly onToggleTag: (tag: string) => void;
  readonly onClearTags: () => void;
  readonly onCreateCollection: (name: string, parentId: string | null) => void;
}

export function CollectionsSidebar({
  collections,
  collectionCounts,
  activeScope,
  tags,
  selectedTags,
  onSelectScope,
  onToggleTag,
  onClearTags,
  onCreateCollection,
}: CollectionsSidebarProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    'col-dist': true,
    'col-cog': true,
  });
  const [addingCollection, setAddingCollection] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [newCollectionParent, setNewCollectionParent] = useState<string>('');
  const [tagSearch, setTagSearch] = useState('');

  const topLevel = collections.filter((c) => !c.parentId);
  const childrenByParent = new Map<string, ZotCollection[]>();
  for (const col of collections) {
    if (col.parentId) {
      const list = childrenByParent.get(col.parentId) ?? [];
      list.push(col);
      childrenByParent.set(col.parentId, list);
    }
  }

  const handleSubmitCollection = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCollectionName.trim();
    if (!trimmed) return;
    onCreateCollection(trimmed, newCollectionParent || null);
    if (newCollectionParent) {
      setExpanded((prev) => ({ ...prev, [newCollectionParent]: true }));
    }
    setNewCollectionName('');
    setNewCollectionParent('');
    setAddingCollection(false);
  };

  const renderCollectionNode = (col: ZotCollection, depth: number) => {
    const children = childrenByParent.get(col.id) ?? [];
    const hasChildren = children.length > 0;
    const isExpanded = expanded[col.id] ?? true;
    const isActive = activeScope === col.id;
    const count = collectionCounts[col.id] ?? 0;

    return (
      <div key={col.id}>
        <div
          className={`group flex items-center gap-1 rounded-md pr-2 py-1 text-xs transition ${
            isActive
              ? 'bg-[var(--zot-accent-soft)] font-semibold text-[var(--zot-accent)]'
              : 'text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
          }`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              aria-label={isExpanded ? `Collapse ${col.name}` : `Expand ${col.name}`}
              onClick={() => setExpanded((prev) => ({ ...prev, [col.id]: !isExpanded }))}
              className="p-0.5 text-[var(--zot-muted)] hover:text-[var(--zot-text)] cursor-pointer"
            >
              {isExpanded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}
          <button
            type="button"
            onClick={() => onSelectScope(col.id)}
            className="flex flex-1 items-center gap-1.5 text-left min-w-0 cursor-pointer"
          >
            {isActive ? (
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--zot-accent)]" />
            ) : (
              <Folder className="h-3.5 w-3.5 shrink-0 text-[var(--zot-muted)]" />
            )}
            <span className="truncate">{col.name}</span>
          </button>
          <span className="text-[11px] tabular-nums text-[var(--zot-muted)]">{count}</span>
        </div>
        {hasChildren && isExpanded && (
          <div>{children.map((child) => renderCollectionNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const visibleTags = tagSearch.trim()
    ? tags.filter((t) => t.name.toLowerCase().includes(tagSearch.trim().toLowerCase()))
    : tags;

  return (
    <aside
      aria-label="Collections and tags"
      className="flex w-56 lg:w-60 shrink-0 flex-col border-r border-[var(--zot-border)] bg-[var(--zot-sidebar)] select-none"
    >
      {/* Library & Nested Collections */}
      <div className="flex-1 overflow-y-auto px-2 py-2.5 space-y-0.5">
        <div className="flex items-center justify-between px-2 pb-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
            My Library
          </span>
          <button
            type="button"
            onClick={() => setAddingCollection((prev) => !prev)}
            title="New Collection"
            aria-label="New Collection"
            className="rounded p-0.5 text-[var(--zot-muted)] hover:bg-[var(--zot-surface-hover)] hover:text-[var(--zot-text)] cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        </div>

        {addingCollection && (
          <form
            onSubmit={handleSubmitCollection}
            className="mb-2 space-y-1.5 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface)] p-2"
          >
            <input
              type="text"
              aria-label="Collection name"
              value={newCollectionName}
              onChange={(e) => setNewCollectionName(e.target.value)}
              placeholder="Collection name…"
              autoFocus
              className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
            />
            <select
              aria-label="Parent collection"
              value={newCollectionParent}
              onChange={(e) => setNewCollectionParent(e.target.value)}
              className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-1.5 py-1 text-[11px] text-[var(--zot-text-secondary)]"
            >
              <option value="">Top-level collection</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  Inside: {c.name}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-1">
              <button
                type="button"
                onClick={() => setAddingCollection(false)}
                className="rounded px-2 py-0.5 text-[11px] text-[var(--zot-muted)] hover:bg-[var(--zot-surface-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-[var(--zot-accent)] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[var(--zot-accent-hover)] cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        )}

        <button
          type="button"
          onClick={() => onSelectScope('all')}
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition cursor-pointer ${
            activeScope === 'all'
              ? 'bg-[var(--zot-accent-soft)] font-semibold text-[var(--zot-accent)]'
              : 'text-[var(--zot-text)] hover:bg-[var(--zot-surface-hover)]'
          }`}
        >
          <Library className="h-3.5 w-3.5 shrink-0" />
          <span className="flex-1 text-left truncate">All Items</span>
          <span className="text-[11px] tabular-nums text-[var(--zot-muted)]">
            {collectionCounts.all ?? 0}
          </span>
        </button>

        <div className="pt-0.5 space-y-0.5">
          {topLevel.map((col) => renderCollectionNode(col, 0))}
        </div>

        <div className="my-2 border-t border-[var(--zot-border)]" />

        <button
          type="button"
          onClick={() => onSelectScope('starred')}
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition cursor-pointer ${
            activeScope === 'starred'
              ? 'bg-[var(--zot-accent-soft)] font-semibold text-[var(--zot-accent)]'
              : 'text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
          }`}
        >
          <Star className="h-3.5 w-3.5 shrink-0 text-amber-500" />
          <span className="flex-1 text-left truncate">Starred</span>
          <span className="text-[11px] tabular-nums text-[var(--zot-muted)]">
            {collectionCounts.starred ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onSelectScope('unfiled')}
          className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs transition cursor-pointer ${
            activeScope === 'unfiled'
              ? 'bg-[var(--zot-accent-soft)] font-semibold text-[var(--zot-accent)]'
              : 'text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
          }`}
        >
          <Inbox className="h-3.5 w-3.5 shrink-0 text-[var(--zot-muted)]" />
          <span className="flex-1 text-left truncate">Unfiled Items</span>
          <span className="text-[11px] tabular-nums text-[var(--zot-muted)]">
            {collectionCounts.unfiled ?? 0}
          </span>
        </button>
      </div>

      {/* Classic Zotero Bottom-Left Color-Coded Tag Selector */}
      <div className="flex h-52 shrink-0 flex-col border-t border-[var(--zot-border)] bg-[var(--zot-sidebar)] px-2.5 py-2">
        <div className="mb-1.5 flex items-center justify-between gap-1">
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
            <Tag className="h-3 w-3" />
            Tags
          </span>
          {selectedTags.length > 0 && (
            <button
              type="button"
              onClick={onClearTags}
              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[var(--zot-accent)] hover:underline cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
              Clear ({selectedTags.length})
            </button>
          )}
        </div>

        <input
          type="text"
          aria-label="Filter tags"
          value={tagSearch}
          onChange={(e) => setTagSearch(e.target.value)}
          placeholder="Filter tags…"
          className="mb-2 w-full rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2 py-1 text-[11px] text-[var(--zot-text)] placeholder:text-[var(--zot-muted)] focus:border-[var(--zot-accent)] focus:outline-none"
        />

        <div className="flex-1 overflow-y-auto">
          <div className="flex flex-wrap gap-1">
            {visibleTags.map((tag) => {
              const active = selectedTags.includes(tag.name);
              return (
                <button
                  key={tag.name}
                  type="button"
                  onClick={() => onToggleTag(tag.name)}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition cursor-pointer ${
                    active
                      ? 'border-[var(--zot-accent)] bg-[var(--zot-accent)] text-white font-medium'
                      : 'border-[var(--zot-border)] bg-[var(--zot-surface)] text-[var(--zot-text-secondary)] hover:border-[var(--zot-border-strong)]'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: active ? '#ffffff' : tag.color }}
                  />
                  <span className="truncate max-w-[120px]">{tag.name}</span>
                  <span className={`text-[10px] ${active ? 'text-white/80' : 'text-[var(--zot-muted)]'}`}>
                    {tag.count}
                  </span>
                </button>
              );
            })}
            {visibleTags.length === 0 && (
              <span className="text-[11px] text-[var(--zot-muted)]">No matching tags.</span>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
