import { useState } from 'react';
import { Check, Copy, Quote } from 'lucide-react';
import { formatBibliography, formatCitation } from '@/core/citations';
import {
  ZOT_CITATION_STYLE_LABELS,
  ZOT_CITATION_STYLES,
  type ZotCitationStyle,
  type ZotReference,
} from '@/core/types';

export interface BibliographyBarProps {
  readonly style: ZotCitationStyle;
  readonly selectedItem: ZotReference | null;
  readonly visibleItems: readonly ZotReference[];
  readonly onStyleChange: (style: ZotCitationStyle) => void;
}

export function BibliographyBar({
  style,
  selectedItem,
  visibleItems,
  onStyleChange,
}: BibliographyBarProps) {
  const [scope, setScope] = useState<'selected' | 'collection'>('selected');
  const [copied, setCopied] = useState(false);

  const previewText =
    scope === 'selected' && selectedItem
      ? formatCitation(selectedItem, style, 1)
      : formatBibliography(visibleItems, style);

  const handleCopy = async () => {
    if (!previewText) return;
    try {
      await navigator.clipboard?.writeText(previewText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section
      aria-label="Citation and bibliography preview"
      className="flex shrink-0 flex-col border-t border-[var(--zot-border)] bg-[var(--zot-sidebar)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--zot-border)] px-3 py-1.5">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
            <Quote className="h-3 w-3 text-[var(--zot-accent)]" />
            Quick Copy
          </span>
          <select
            data-testid="zot-style-select"
            aria-label="Citation style"
            value={style}
            onChange={(e) => onStyleChange(e.target.value as ZotCitationStyle)}
            className="rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2 py-0.5 text-xs font-medium text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
          >
            {ZOT_CITATION_STYLES.map((s) => (
              <option key={s} value={s}>
                {ZOT_CITATION_STYLE_LABELS[s]}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setScope('selected')}
              className={`rounded px-2 py-0.5 transition cursor-pointer ${
                scope === 'selected'
                  ? 'bg-[var(--zot-accent)] text-white font-medium'
                  : 'text-[var(--zot-text-secondary)] hover:text-[var(--zot-text)]'
              }`}
            >
              Selected
            </button>
            <button
              type="button"
              onClick={() => setScope('collection')}
              className={`rounded px-2 py-0.5 transition cursor-pointer ${
                scope === 'collection'
                  ? 'bg-[var(--zot-accent)] text-white font-medium'
                  : 'text-[var(--zot-text-secondary)] hover:text-[var(--zot-text)]'
              }`}
            >
              View ({visibleItems.length})
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          disabled={!previewText}
          className="inline-flex items-center gap-1 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2.5 py-1 text-xs font-medium text-[var(--zot-text)] transition hover:border-[var(--zot-accent)] hover:text-[var(--zot-accent)] disabled:opacity-40 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Bibliography</span>
            </>
          )}
        </button>
      </div>

      <div
        data-testid="zot-bib-preview"
        className={`max-h-32 overflow-y-auto px-3 py-2 text-xs leading-relaxed text-[var(--zot-text)] whitespace-pre-wrap select-text ${
          style === 'bibtex' ? 'font-mono text-[11px] bg-[var(--zot-code-bg)]' : 'font-serif-bib'
        }`}
      >
        {previewText || 'Select a reference to preview formatted citations.'}
      </div>
    </section>
  );
}
