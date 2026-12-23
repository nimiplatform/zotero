import { useState } from 'react';
import {
  Check,
  CloudUpload,
  Copy,
  ExternalLink,
  FileSearch,
  Highlighter,
  Info,
  Paperclip,
  Plus,
  RefreshCw,
  Sparkles,
  StickyNote,
  Tag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { createZotId, generateCiteKey } from '@/core/bibtex';
import {
  ZOT_HIGHLIGHT_META,
  ZOT_ITEM_TYPE_LABELS,
  ZOT_ITEM_TYPES,
  ZOT_TAG_PALETTE,
  type ZotAnnotation,
  type ZotAttachment,
  type ZotCollection,
  type ZotCreator,
  type ZotHighlightColor,
  type ZotItemType,
  type ZotNote,
  type ZotReference,
} from '@/core/types';

export type InspectorTab = 'info' | 'notes' | 'attachments' | 'annotations' | 'tags';

export interface InspectorPaneProps {
  readonly item: ZotReference | null;
  readonly collections: readonly ZotCollection[];
  readonly tagColors: Readonly<Record<string, string>>;
  readonly activeTab: InspectorTab;
  readonly isDark: boolean;
  readonly canPushRemoteNotes?: boolean;
  readonly onTabChange: (tab: InspectorTab) => void;
  readonly onUpdateItem: (id: string, patch: Partial<ZotReference>) => void;
  readonly onDeleteItem: (id: string) => void;
  readonly onSetTagColor: (tag: string, color: string) => void;
  readonly onInspectAttachment?: (itemId: string, attachment: ZotAttachment) => Promise<void>;
  readonly onPushNoteToZotero?: (item: ZotReference, note: ZotNote) => Promise<void>;
}

const HIGHLIGHT_COLORS: readonly ZotHighlightColor[] = ['yellow', 'red', 'green', 'blue', 'purple'];

export function InspectorPane({
  item,
  collections,
  tagColors,
  activeTab,
  isDark,
  canPushRemoteNotes = false,
  onTabChange,
  onUpdateItem,
  onDeleteItem,
  onSetTagColor,
  onInspectAttachment,
  onPushNoteToZotero,
}: InspectorPaneProps) {
  const [highlightFilter, setHighlightFilter] = useState<ZotHighlightColor | 'all'>('all');
  const [newHighlightColor, setNewHighlightColor] = useState<ZotHighlightColor>('yellow');
  const [newHighlightPage, setNewHighlightPage] = useState('');
  const [newHighlightQuote, setNewHighlightQuote] = useState('');
  const [newHighlightComment, setNewHighlightComment] = useState('');
  const [newTagInput, setNewTagInput] = useState('');
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);
  const [loadingAttachmentKey, setLoadingAttachmentKey] = useState<string | null>(null);
  const [pushingNoteId, setPushingNoteId] = useState<string | null>(null);

  if (!item) {
    return (
      <aside
        aria-label="Reference inspector"
        className="flex w-80 xl:w-96 shrink-0 flex-col items-center justify-center border-l border-[var(--zot-border)] bg-[var(--zot-surface)] p-6 text-center"
      >
        <Info className="mb-2 h-7 w-7 text-[var(--zot-muted)]" />
        <p className="text-xs font-medium text-[var(--zot-text-secondary)]">
          No item selected
        </p>
        <p className="mt-1 text-[11px] text-[var(--zot-muted)]">
          Choose a reference in the library table to inspect metadata, reading notes, highlight
          annotations, and color-coded tags.
        </p>
      </aside>
    );
  }

  const updateField = <K extends keyof ZotReference>(key: K, value: ZotReference[K]) => {
    onUpdateItem(item.id, {
      [key]: value,
      dateModified: new Date().toISOString(),
    });
  };

  const handleCreatorChange = (index: number, patch: Partial<ZotCreator>) => {
    const next = item.creators.map((c, i) => (i === index ? { ...c, ...patch } : c));
    updateField('creators', next);
  };

  const handleAddCreator = () => {
    updateField('creators', [...item.creators, { firstName: '', lastName: '', role: 'author' }]);
  };

  const handleRemoveCreator = (index: number) => {
    updateField(
      'creators',
      item.creators.filter((_, i) => i !== index),
    );
  };

  const handleToggleCollection = (colId: string) => {
    const exists = item.collectionIds.includes(colId);
    const next = exists
      ? item.collectionIds.filter((c) => c !== colId)
      : [...item.collectionIds, colId];
    updateField('collectionIds', next);
  };

  const handleAddNote = () => {
    const now = new Date().toISOString();
    const note: ZotNote = {
      id: createZotId('note'),
      title: 'Reading Note',
      content: '',
      createdAt: now,
      updatedAt: now,
    };
    updateField('notes', [note, ...item.notes]);
  };

  const handleUpdateNote = (noteId: string, patch: Partial<ZotNote>) => {
    const now = new Date().toISOString();
    updateField(
      'notes',
      item.notes.map((n) => (n.id === noteId ? { ...n, ...patch, updatedAt: now } : n)),
    );
  };

  const handleDeleteNote = (noteId: string) => {
    updateField(
      'notes',
      item.notes.filter((n) => n.id !== noteId),
    );
  };

  const handleAddAnnotation = (e: React.FormEvent) => {
    e.preventDefault();
    const quote = newHighlightQuote.trim();
    if (!quote) return;
    const ann: ZotAnnotation = {
      id: createZotId('ann'),
      color: newHighlightColor,
      page: newHighlightPage.trim() || 'p. 1',
      quote,
      comment: newHighlightComment.trim(),
      createdAt: new Date().toISOString(),
    };
    updateField('annotations', [ann, ...item.annotations]);
    setNewHighlightQuote('');
    setNewHighlightComment('');
    setNewHighlightPage('');
  };

  const handleDeleteAnnotation = (annId: string) => {
    updateField(
      'annotations',
      item.annotations.filter((a) => a.id !== annId),
    );
  };

  const handleExtractAnnotationsToNote = () => {
    if (item.annotations.length === 0) return;
    const now = new Date().toISOString();
    const body = item.annotations
      .map(
        (a) =>
          `> "${a.quote}" (${a.page}, ${ZOT_HIGHLIGHT_META[a.color].label})${
            a.comment ? `\n${a.comment}` : ''
          }`,
      )
      .join('\n\n');
    const extracted: ZotNote = {
      id: createZotId('note'),
      title: `Extracted Annotations (${item.annotations.length})`,
      content: body,
      createdAt: now,
      updatedAt: now,
    };
    updateField('notes', [extracted, ...item.notes]);
    onTabChange('notes');
  };

  const handleAddTag = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newTagInput.trim().replace(/^#+/, '');
    if (!cleaned) return;
    if (!item.tags.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      updateField('tags', [...item.tags, cleaned]);
    }
    setNewTagInput('');
  };

  const handleRemoveTag = (tag: string) => {
    updateField(
      'tags',
      item.tags.filter((t) => t !== tag),
    );
  };

  const filteredAnnotations =
    highlightFilter === 'all'
      ? item.annotations
      : item.annotations.filter((a) => a.color === highlightFilter);

  const attachments = item.attachments ?? [];
  const tabs: readonly { id: InspectorTab; label: string; count?: number; icon: React.ReactNode }[] =
    [
      { id: 'info', label: 'Info', icon: <Info className="h-3.5 w-3.5" /> },
      {
        id: 'attachments',
        label: 'Files',
        count: attachments.length,
        icon: <Paperclip className="h-3.5 w-3.5" />,
      },
      {
        id: 'notes',
        label: 'Notes',
        count: item.notes.length,
        icon: <StickyNote className="h-3.5 w-3.5" />,
      },
      {
        id: 'annotations',
        label: 'Highlights',
        count: item.annotations.length,
        icon: <Highlighter className="h-3.5 w-3.5" />,
      },
      {
        id: 'tags',
        label: 'Tags',
        count: item.tags.length,
        icon: <Tag className="h-3.5 w-3.5" />,
      },
    ];

  return (
    <aside
      aria-label="Reference inspector"
      className="flex w-80 xl:w-96 shrink-0 flex-col border-l border-[var(--zot-border)] bg-[var(--zot-surface)]"
    >
      {/* Tab bar */}
      <div className="flex items-center overflow-x-auto border-b border-[var(--zot-border)] bg-[var(--zot-sidebar)] px-1.5 pt-1.5">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`zot-tab-${tab.id}`}
              onClick={() => onTabChange(tab.id)}
              className={`inline-flex items-center gap-1 rounded-t-md border-b-2 px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                active
                  ? 'border-[var(--zot-accent)] bg-[var(--zot-surface)] text-[var(--zot-accent)]'
                  : 'border-transparent text-[var(--zot-text-secondary)] hover:text-[var(--zot-text)]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span className="rounded-full bg-[var(--zot-surface-subtle)] px-1.5 text-[10px] tabular-nums text-[var(--zot-muted)]">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
        {activeTab === 'info' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <select
                aria-label="Item Type"
                value={item.itemType}
                onChange={(e) => updateField('itemType', e.target.value as ZotItemType)}
                className="rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs font-medium text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
              >
                {ZOT_ITEM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ZOT_ITEM_TYPE_LABELS[t]}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => onDeleteItem(item.id)}
                title="Delete reference"
                aria-label="Delete reference"
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[var(--zot-muted)] hover:bg-red-500/10 hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            </div>

            <label className="block space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                Title
              </span>
              <textarea
                aria-label="Reference Title"
                rows={2}
                value={item.title}
                onChange={(e) => updateField('title', e.target.value)}
                className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1.5 text-xs font-medium text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
              />
            </label>

            {/* Creators */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  Creators
                </span>
                <button
                  type="button"
                  onClick={handleAddCreator}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--zot-accent)] hover:underline cursor-pointer"
                >
                  <UserPlus className="h-3 w-3" />
                  Add
                </button>
              </div>
              <div className="space-y-1">
                {item.creators.map((creator, idx) => (
                  <div key={`${item.id}-creator-${idx}`} className="flex items-center gap-1">
                    <input
                      type="text"
                      aria-label={`Creator ${idx + 1} last name`}
                      value={creator.lastName}
                      onChange={(e) => handleCreatorChange(idx, { lastName: e.target.value })}
                      placeholder="Last"
                      className="w-1/2 rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                    />
                    <input
                      type="text"
                      aria-label={`Creator ${idx + 1} first name`}
                      value={creator.firstName}
                      onChange={(e) => handleCreatorChange(idx, { firstName: e.target.value })}
                      placeholder="First"
                      className="w-1/2 rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Remove creator"
                      onClick={() => handleRemoveCreator(idx)}
                      className="p-1 text-[var(--zot-muted)] hover:text-red-600 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Metadata grid */}
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  Year
                </span>
                <input
                  type="number"
                  aria-label="Publication Year"
                  value={item.year ?? ''}
                  onChange={(e) => {
                    const v = e.target.value.trim();
                    updateField('year', v ? Number.parseInt(v, 10) : null);
                  }}
                  className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs tabular-nums text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  <span>Citation Key</span>
                  <button
                    type="button"
                    title="Regenerate citation key"
                    onClick={() =>
                      updateField('citeKey', generateCiteKey(item.creators, item.year, item.title))
                    }
                    className="text-[var(--zot-muted)] hover:text-[var(--zot-accent)] cursor-pointer"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                  </button>
                </span>
                <input
                  type="text"
                  aria-label="Citation Key"
                  value={item.citeKey}
                  onChange={(e) => updateField('citeKey', e.target.value)}
                  className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 font-mono text-[11px] text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                Venue / Journal / Publisher
              </span>
              <input
                type="text"
                aria-label="Venue"
                value={item.venue}
                onChange={(e) => updateField('venue', e.target.value)}
                className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-3 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  Volume
                </span>
                <input
                  type="text"
                  value={item.volume ?? ''}
                  onChange={(e) => updateField('volume', e.target.value || undefined)}
                  className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  Issue
                </span>
                <input
                  type="text"
                  value={item.issue ?? ''}
                  onChange={(e) => updateField('issue', e.target.value || undefined)}
                  className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  Pages
                </span>
                <input
                  type="text"
                  value={item.pages ?? ''}
                  onChange={(e) => updateField('pages', e.target.value || undefined)}
                  className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  <span>DOI</span>
                  {item.doi && (
                    <a
                      href={`https://doi.org/${item.doi}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[var(--zot-link)] hover:underline"
                    >
                      Open <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </span>
                <input
                  type="text"
                  aria-label="DOI"
                  value={item.doi ?? ''}
                  onChange={(e) => updateField('doi', e.target.value.trim() || undefined)}
                  placeholder="10.1145/..."
                  className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 font-mono text-[11px] text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                  <span>arXiv ID</span>
                  {item.arxivId && (
                    <a
                      href={`https://arxiv.org/abs/${item.arxivId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-0.5 text-[var(--zot-link)] hover:underline"
                    >
                      Open <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  )}
                </span>
                <input
                  type="text"
                  aria-label="arXiv ID"
                  value={item.arxivId ?? ''}
                  onChange={(e) => updateField('arxivId', e.target.value.trim() || undefined)}
                  placeholder="1706.03762"
                  className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 font-mono text-[11px] text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                Abstract
              </span>
              <textarea
                aria-label="Abstract"
                rows={4}
                value={item.abstractNote}
                onChange={(e) => updateField('abstractNote', e.target.value)}
                className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1.5 text-xs leading-relaxed text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
              />
            </label>

            {/* Collections membership */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                Collections
              </span>
              <div className="flex flex-wrap gap-1.5">
                {collections.map((col) => {
                  const checked = item.collectionIds.includes(col.id);
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => handleToggleCollection(col.id)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] transition cursor-pointer ${
                        checked
                          ? 'border-[var(--zot-accent)] bg-[var(--zot-accent-soft)] font-medium text-[var(--zot-accent)]'
                          : 'border-[var(--zot-border)] bg-[var(--zot-bg)] text-[var(--zot-text-secondary)] hover:border-[var(--zot-border-strong)]'
                      }`}
                    >
                      {checked ? '✓ ' : '+ '}
                      {col.name}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {activeTab === 'attachments' && (
          <div className="space-y-3" data-testid="zot-attachments-pane">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--zot-text-secondary)]">
                Zotero Attachments ({attachments.length})
              </span>
            </div>

            {attachments.length === 0 ? (
              <p className="rounded-md border border-dashed border-[var(--zot-border)] p-4 text-center text-[11px] text-[var(--zot-muted)]">
                No child attachments found for this item. Connect to Zotero 7 Local API or Zotero
                Web API v3 to inspect PDF and text attachments.
              </p>
            ) : (
              attachments.map((att) => {
                const isLoading = loadingAttachmentKey === att.zoteroKey;
                return (
                  <div
                    key={att.id}
                    data-testid={`zot-attachment-${att.zoteroKey}`}
                    className="space-y-2 rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[var(--zot-text)]">
                          {att.title}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--zot-muted)] truncate">
                          {att.filename} · {att.contentType}
                          {typeof att.sizeBytes === 'number' ? ` · ${att.sizeBytes} B` : ''}
                        </div>
                      </div>
                      {onInspectAttachment && (
                        <button
                          type="button"
                          disabled={isLoading}
                          data-testid={`zot-inspect-att-${att.zoteroKey}`}
                          onClick={async () => {
                            setLoadingAttachmentKey(att.zoteroKey);
                            try {
                              await onInspectAttachment(item.id, att);
                            } finally {
                              setLoadingAttachmentKey(null);
                            }
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--zot-accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--zot-accent-hover)] disabled:opacity-60 cursor-pointer"
                        >
                          <FileSearch className="h-3 w-3" />
                          <span>{isLoading ? 'Loading…' : 'Inspect File'}</span>
                        </button>
                      )}
                    </div>

                    {att.pdfHeaderValid && (
                      <div className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                        Verified PDF {att.pdfVersion ? `v${att.pdfVersion}` : ''}
                      </div>
                    )}

                    {att.textExcerpt && (
                      <pre
                        data-testid={`zot-att-excerpt-${att.zoteroKey}`}
                        className="max-h-48 overflow-auto rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] p-2 font-mono text-[11px] leading-relaxed text-[var(--zot-text-secondary)] whitespace-pre-wrap"
                      >
                        {att.textExcerpt}
                      </pre>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'notes' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--zot-text-secondary)]">
                Reading Notes ({item.notes.length})
              </span>
              <button
                type="button"
                onClick={handleAddNote}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--zot-accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--zot-accent-hover)] cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                Add Note
              </button>
            </div>

            {item.notes.length === 0 ? (
              <p className="rounded-md border border-dashed border-[var(--zot-border)] p-4 text-center text-[11px] text-[var(--zot-muted)]">
                No reading notes yet. Capture takeaways, critiques, or extract highlight annotations
                from the Highlights tab.
              </p>
            ) : (
              item.notes.map((note) => (
                <div
                  key={note.id}
                  className="space-y-1.5 rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] p-2.5"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <input
                      type="text"
                      aria-label="Note title"
                      value={note.title}
                      onChange={(e) => handleUpdateNote(note.id, { title: e.target.value })}
                      className="flex-1 bg-transparent text-xs font-semibold text-[var(--zot-text)] focus:outline-none"
                    />
                    {note.aiGenerated && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-[var(--zot-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--zot-accent)]">
                        <Sparkles className="h-2.5 w-2.5" />
                        AI
                      </span>
                    )}
                    {canPushRemoteNotes && item.zoteroKey && onPushNoteToZotero && (
                      <button
                        type="button"
                        disabled={pushingNoteId === note.id}
                        data-testid={`zot-push-note-${note.id}`}
                        title="Sync this note to Zotero Web API v3 (with If-Unmodified-Since-Version guard)"
                        onClick={async () => {
                          setPushingNoteId(note.id);
                          try {
                            await onPushNoteToZotero(item, note);
                          } finally {
                            setPushingNoteId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded border border-[var(--zot-border)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--zot-accent)] hover:border-[var(--zot-accent)] disabled:opacity-50 cursor-pointer"
                      >
                        <CloudUpload className="h-3 w-3" />
                        <span>{pushingNoteId === note.id ? 'Syncing…' : 'Sync'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Copy note"
                      onClick={() => {
                        void navigator.clipboard?.writeText(`${note.title}\n\n${note.content}`);
                        setCopiedNoteId(note.id);
                        setTimeout(() => setCopiedNoteId(null), 1500);
                      }}
                      className="p-1 text-[var(--zot-muted)] hover:text-[var(--zot-text)] cursor-pointer"
                    >
                      {copiedNoteId === note.id ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete note"
                      onClick={() => handleDeleteNote(note.id)}
                      className="p-1 text-[var(--zot-muted)] hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                  <textarea
                    aria-label="Note content"
                    rows={5}
                    value={note.content}
                    onChange={(e) => handleUpdateNote(note.id, { content: e.target.value })}
                    placeholder="Write scholarly notes, methodology critiques, or inline (Author, Year) links…"
                    className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] p-2 text-xs leading-relaxed text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                  />
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'annotations' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setHighlightFilter('all')}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                    highlightFilter === 'all'
                      ? 'bg-[var(--zot-text)] text-[var(--zot-surface)]'
                      : 'bg-[var(--zot-surface-subtle)] text-[var(--zot-text-secondary)]'
                  }`}
                >
                  All
                </button>
                {HIGHLIGHT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    title={ZOT_HIGHLIGHT_META[color].label}
                    aria-label={`Filter ${color} highlights`}
                    onClick={() => setHighlightFilter(color)}
                    className={`h-4 w-4 rounded-full border-2 transition cursor-pointer ${
                      highlightFilter === color
                        ? 'scale-110 border-[var(--zot-text)]'
                        : 'border-transparent opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: ZOT_HIGHLIGHT_META[color].hex }}
                  />
                ))}
              </div>
              {item.annotations.length > 0 && (
                <button
                  type="button"
                  onClick={handleExtractAnnotationsToNote}
                  className="text-[11px] font-medium text-[var(--zot-accent)] hover:underline cursor-pointer"
                >
                  Extract to Note
                </button>
              )}
            </div>

            {/* New highlight annotation composer */}
            <form
              onSubmit={handleAddAnnotation}
              className="space-y-2 rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {HIGHLIGHT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      title={ZOT_HIGHLIGHT_META[c].label}
                      aria-label={`Select ${c} highlight`}
                      onClick={() => setNewHighlightColor(c)}
                      className={`h-4 w-4 rounded-full border-2 cursor-pointer ${
                        newHighlightColor === c ? 'border-[var(--zot-text)] scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: ZOT_HIGHLIGHT_META[c].hex }}
                    />
                  ))}
                  <span className="text-[10px] text-[var(--zot-muted)]">
                    {ZOT_HIGHLIGHT_META[newHighlightColor].label}
                  </span>
                </div>
                <input
                  type="text"
                  aria-label="Highlight page"
                  value={newHighlightPage}
                  onChange={(e) => setNewHighlightPage(e.target.value)}
                  placeholder="p. 12"
                  className="w-16 rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] px-1.5 py-0.5 text-[11px] text-[var(--zot-text)]"
                />
              </div>
              <textarea
                rows={2}
                aria-label="Highlighted passage"
                value={newHighlightQuote}
                onChange={(e) => setNewHighlightQuote(e.target.value)}
                placeholder="Highlighted passage excerpt…"
                className="w-full rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
              />
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label="Margin commentary"
                  value={newHighlightComment}
                  onChange={(e) => setNewHighlightComment(e.target.value)}
                  placeholder="Margin comment (optional)…"
                  className="flex-1 rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded bg-[var(--zot-accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--zot-accent-hover)] cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>

            {/* Annotations list */}
            {filteredAnnotations.length === 0 ? (
              <p className="rounded-md border border-dashed border-[var(--zot-border)] p-4 text-center text-[11px] text-[var(--zot-muted)]">
                No highlighted passages yet.
              </p>
            ) : (
              filteredAnnotations.map((ann) => {
                const meta = ZOT_HIGHLIGHT_META[ann.color];
                return (
                  <div
                    key={ann.id}
                    className="rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] p-2.5 space-y-1.5"
                    style={{ borderLeftWidth: '4px', borderLeftColor: meta.hex }}
                  >
                    <div className="flex items-center justify-between text-[10px] text-[var(--zot-muted)]">
                      <span className="font-semibold uppercase tracking-wide">{meta.label}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono">{ann.page}</span>
                        <button
                          type="button"
                          aria-label="Delete highlight"
                          onClick={() => handleDeleteAnnotation(ann.id)}
                          className="hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <blockquote
                      className="rounded px-2 py-1 font-serif-bib text-xs italic leading-relaxed text-[var(--zot-text)]"
                      style={{ backgroundColor: isDark ? meta.bgDark : meta.bgLight }}
                    >
                      “{ann.quote}”
                    </blockquote>
                    {ann.comment && (
                      <p className="text-[11px] leading-snug text-[var(--zot-text-secondary)]">
                        {ann.comment}
                      </p>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'tags' && (
          <div className="space-y-3">
            <form onSubmit={handleAddTag} className="flex gap-1.5">
              <input
                type="text"
                aria-label="Add tag"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                placeholder="Add tag (e.g. to-read, crdt)…"
                className="flex-1 rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded bg-[var(--zot-accent)] px-2.5 py-1 text-xs font-medium text-white hover:bg-[var(--zot-accent-hover)] cursor-pointer"
              >
                Add
              </button>
            </form>

            {item.tags.length === 0 ? (
              <p className="text-[11px] text-[var(--zot-muted)]">No tags attached to this item.</p>
            ) : (
              <div className="space-y-2">
                {item.tags.map((tag) => {
                  const currentColor = tagColors[tag] ?? ZOT_TAG_PALETTE[0]!;
                  return (
                    <div
                      key={tag}
                      className="flex items-center justify-between gap-2 rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: currentColor }}
                        />
                        <span className="truncate font-medium text-[var(--zot-text)]">{tag}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        {ZOT_TAG_PALETTE.slice(0, 6).map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            aria-label={`Set color ${hex} for tag ${tag}`}
                            onClick={() => onSetTagColor(tag, hex)}
                            className={`h-3 w-3 rounded-full border cursor-pointer ${
                              currentColor === hex ? 'border-[var(--zot-text)] scale-110' : 'border-transparent'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                        <button
                          type="button"
                          aria-label={`Remove tag ${tag}`}
                          onClick={() => handleRemoveTag(tag)}
                          className="ml-1 text-[var(--zot-muted)] hover:text-red-600 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
