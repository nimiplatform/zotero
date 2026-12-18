import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileUp, Upload, X } from 'lucide-react';
import {
  importReferencesAuto,
  serializeBibTeX,
  serializeCSLJson,
  serializeRIS,
} from '@/core/bibtex';
import { formatBibliography } from '@/core/citations';
import type { ZotCitationStyle, ZotCollection, ZotReference } from '@/core/types';

export interface ImportExportModalProps {
  readonly initialMode: 'import' | 'export';
  readonly collections: readonly ZotCollection[];
  readonly activeCollectionId: string | null;
  readonly selectedItem: ZotReference | null;
  readonly visibleItems: readonly ZotReference[];
  readonly allItems: readonly ZotReference[];
  readonly citationStyle: ZotCitationStyle;
  readonly onImportItems: (items: readonly ZotReference[]) => void;
  readonly onClose: () => void;
}

const SAMPLE_BIBTEX = `@article{brewer2012cap,
  title = {CAP Twelve Years Later: How the "Rules" Have Changed},
  author = {Brewer, Eric},
  year = {2012},
  journal = {Computer},
  volume = {45},
  number = {2},
  pages = {23--29},
  doi = {10.1109/MC.2012.37},
  keywords = {consensus, distributed-systems},
  abstract = {The CAP theorem asserts that any networked shared-data system can have at most two of three desirable properties. Designers should optimize explicit latency and consistency trade-offs rather than treating CAP as a binary choice.}
}`;

export function ImportExportModal({
  initialMode,
  collections,
  activeCollectionId,
  selectedItem,
  visibleItems,
  allItems,
  citationStyle,
  onImportItems,
  onClose,
}: ImportExportModalProps) {
  const [mode, setMode] = useState<'import' | 'export'>(initialMode);
  const [rawInput, setRawInput] = useState('');
  const [targetCollectionId, setTargetCollectionId] = useState<string>(activeCollectionId ?? '');
  const [exportFormat, setExportFormat] = useState<'bibtex' | 'csl-json' | 'ris' | 'bibliography'>(
    'bibtex',
  );
  const [exportScope, setExportScope] = useState<'selected' | 'view' | 'library'>('view');
  const [copied, setCopied] = useState(false);

  const parsedPreview = useMemo(() => {
    if (!rawInput.trim()) return null;
    return importReferencesAuto(rawInput, {
      collectionIds: targetCollectionId ? [targetCollectionId] : [],
    });
  }, [rawInput, targetCollectionId]);

  const exportTargets =
    exportScope === 'selected' && selectedItem
      ? [selectedItem]
      : exportScope === 'library'
        ? allItems
        : visibleItems;

  const exportPayload = useMemo(() => {
    switch (exportFormat) {
      case 'bibtex':
        return serializeBibTeX(exportTargets);
      case 'csl-json':
        return serializeCSLJson(exportTargets);
      case 'ris':
        return serializeRIS(exportTargets);
      case 'bibliography':
        return formatBibliography(exportTargets, citationStyle);
    }
  }, [exportFormat, exportTargets, citationStyle]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void file.text().then((text) => setRawInput(text));
  };

  const handleConfirmImport = () => {
    if (!parsedPreview || parsedPreview.items.length === 0) return;
    onImportItems(parsedPreview.items);
    onClose();
  };

  const handleDownload = () => {
    if (!exportPayload) return;
    const ext =
      exportFormat === 'bibtex'
        ? 'bib'
        : exportFormat === 'csl-json'
          ? 'json'
          : exportFormat === 'ris'
            ? 'ris'
            : 'txt';
    const mime = exportFormat === 'csl-json' ? 'application/json' : 'text/plain;charset=utf-8';
    const blob = new Blob([exportPayload], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zotero-references.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Import and export references"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
    >
      <div className="flex w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[var(--zot-border)] bg-[var(--zot-surface)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--zot-border)] bg-[var(--zot-sidebar)] px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode('import')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                mode === 'import'
                  ? 'bg-[var(--zot-accent)] text-white'
                  : 'text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
              }`}
            >
              <Upload className="h-3.5 w-3.5" />
              Import (.bib / CSL-JSON / RIS)
            </button>
            <button
              type="button"
              onClick={() => setMode('export')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                mode === 'export'
                  ? 'bg-[var(--zot-accent)] text-white'
                  : 'text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
              }`}
            >
              <Download className="h-3.5 w-3.5" />
              Export Library
            </button>
          </div>
          <button
            type="button"
            aria-label="Close import export modal"
            onClick={onClose}
            className="rounded p-1 text-[var(--zot-muted)] hover:bg-[var(--zot-surface-hover)] hover:text-[var(--zot-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        {mode === 'import' ? (
          <div className="space-y-3 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--zot-text)] hover:border-[var(--zot-accent)] cursor-pointer">
                  <FileUp className="h-3.5 w-3.5 text-[var(--zot-accent)]" />
                  Choose File
                  <input
                    type="file"
                    accept=".bib,.bibtex,.json,.ris,.txt"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setRawInput(SAMPLE_BIBTEX)}
                  className="rounded-md border border-[var(--zot-border)] px-2.5 py-1.5 text-xs text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)] cursor-pointer"
                >
                  Load Sample BibTeX
                </button>
              </div>

              <label className="flex items-center gap-1.5 text-[var(--zot-text-secondary)]">
                <span>Add to:</span>
                <select
                  aria-label="Target collection"
                  value={targetCollectionId}
                  onChange={(e) => setTargetCollectionId(e.target.value)}
                  className="rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-1 text-xs text-[var(--zot-text)]"
                >
                  <option value="">Unfiled (Library root)</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <textarea
              aria-label="Import BibTeX, CSL-JSON, or RIS payload"
              rows={9}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="Paste BibTeX (@article{...}), CSL-JSON ([{...}]), or RIS (TY  - JOUR...) here…"
              className="w-full rounded-md border border-[var(--zot-border)] bg-[var(--zot-code-bg)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
            />

            {parsedPreview && (
              <div className="rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-3 py-2">
                {parsedPreview.items.length > 0 ? (
                  <p className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Detected {parsedPreview.format.toUpperCase()}: ready to import{' '}
                    {parsedPreview.items.length} reference
                    {parsedPreview.items.length === 1 ? '' : 's'} (
                    {parsedPreview.items
                      .slice(0, 2)
                      .map((i) => i.title)
                      .join('; ')}
                    {parsedPreview.items.length > 2 ? '…' : ''}).
                  </p>
                ) : (
                  <p className="text-amber-700 dark:text-amber-400">
                    {parsedPreview.warnings[0] ?? 'No parseable references detected.'}
                  </p>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-[var(--zot-border)] px-3 py-1.5 text-xs font-medium text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!parsedPreview || parsedPreview.items.length === 0}
                onClick={handleConfirmImport}
                className="rounded-md bg-[var(--zot-accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[var(--zot-accent-hover)] disabled:opacity-40 cursor-pointer"
              >
                Import {parsedPreview?.items.length ? `(${parsedPreview.items.length})` : ''}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Export format"
                  value={exportFormat}
                  onChange={(e) =>
                    setExportFormat(
                      e.target.value as 'bibtex' | 'csl-json' | 'ris' | 'bibliography',
                    )
                  }
                  className="rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1 text-xs font-medium text-[var(--zot-text)]"
                >
                  <option value="bibtex">BibTeX (.bib)</option>
                  <option value="csl-json">CSL-JSON (.json)</option>
                  <option value="ris">RIS (.ris)</option>
                  <option value="bibliography">
                    Formatted Bibliography ({citationStyle.toUpperCase()})
                  </option>
                </select>

                <select
                  aria-label="Export scope"
                  value={exportScope}
                  onChange={(e) =>
                    setExportScope(e.target.value as 'selected' | 'view' | 'library')
                  }
                  className="rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1 text-xs text-[var(--zot-text-secondary)]"
                >
                  <option value="view">Current View ({visibleItems.length})</option>
                  <option value="library">Entire Library ({allItems.length})</option>
                  {selectedItem && <option value="selected">Selected Item (1)</option>}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(exportPayload);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--zot-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--zot-text)] hover:border-[var(--zot-accent)] cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 rounded-md bg-[var(--zot-accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--zot-accent-hover)] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
              </div>
            </div>

            <pre className="max-h-80 overflow-auto rounded-md border border-[var(--zot-border)] bg-[var(--zot-code-bg)] p-3 font-mono text-[11px] leading-relaxed text-[var(--zot-text)] whitespace-pre-wrap select-text">
              {exportPayload || 'No references in selected export scope.'}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
