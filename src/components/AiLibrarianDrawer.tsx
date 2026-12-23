import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  FileSearch,
  Loader2,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { formatCreatorColumn } from '@/core/citations';
import { ZOT_ITEM_TYPE_LABELS, type ZotReference } from '@/core/types';
import {
  buildLiteratureReviewMessages,
  buildParseCitationMessages,
  createReferenceFromLibrarianDraft,
  parseLibrarianOutput,
  SAMPLE_LITERATURE_REVIEW_PROMPT,
  SAMPLE_PARSE_CITATION_PROMPT,
  type LibrarianDraft,
  type LibrarianMode,
} from '@/nimi/librarian';
import {
  SLOT_RESEARCH_LIBRARIAN,
  streamResearchLibrarianTurn,
  ZOTERO_AI_MAX_TOKENS,
  type RequireRuntimeFn,
} from '@/nimi/runtime';

export interface AiLibrarianDrawerProps {
  readonly open: boolean;
  readonly activeCollectionName: string;
  readonly activeCollectionId: string | null;
  readonly groundedReferences: readonly ZotReference[];
  readonly activeApiKey?: string | null;
  readonly resetNonce?: number;
  readonly requireRuntimeFn?: RequireRuntimeFn;
  readonly onSaveReference: (reference: ZotReference) => void;
  readonly onClose: () => void;
}

export function AiLibrarianDrawer({
  open,
  activeCollectionName,
  activeCollectionId,
  groundedReferences,
  activeApiKey,
  resetNonce = 0,
  requireRuntimeFn,
  onSaveReference,
  onClose,
}: AiLibrarianDrawerProps) {
  const [mode, setMode] = useState<LibrarianMode>('literature-review');
  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [streamPreview, setStreamPreview] = useState('');
  const [parsedDraft, setParsedDraft] = useState<LibrarianDraft | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setRunning(false);
    }
  }, [open]);

  // Immediately abort & clear AI outputs on Nimi revocation, sign-out, or account switch
  useEffect(() => {
    if (resetNonce === 0) return;
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
    setStreamPreview('');
    setParsedDraft(null);
    setErrorMessage(null);
  }, [resetNonce]);

  if (!open) return null;

  const handleLoadSample = () => {
    setErrorMessage(null);
    setParsedDraft(null);
    setPrompt(
      mode === 'literature-review'
        ? SAMPLE_LITERATURE_REVIEW_PROMPT
        : SAMPLE_PARSE_CITATION_PROMPT,
    );
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setRunning(false);
  };

  const handleGenerate = async () => {
    if (running) {
      handleCancel();
      return;
    }

    const trimmed = prompt.trim();
    if (!trimmed) {
      setErrorMessage('Enter a literature review request or paste a raw citation / abstract first.');
      return;
    }

    setErrorMessage(null);
    setParsedDraft(null);
    setStreamPreview('');
    setRunning(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const messages =
      mode === 'literature-review'
        ? buildLiteratureReviewMessages(
            trimmed,
            activeCollectionName,
            groundedReferences,
            activeApiKey,
          )
        : buildParseCitationMessages(trimmed, activeCollectionName, activeApiKey);

    const result = await streamResearchLibrarianTurn({
      feature: 'AI Research Librarian',
      messages,
      maxTokens: ZOTERO_AI_MAX_TOKENS,
      signal: controller.signal,
      requireRuntimeFn,
      onDelta: (_chunk, fullText) => {
        setStreamPreview(fullText);
      },
    });

    abortRef.current = null;
    setRunning(false);

    if (result.status === 'connection-required' || result.status === 'canceled') {
      // Nimi Center handles connection & model prompts cleanly; do not show an intrusive error
      return;
    }

    if (result.status === 'failed') {
      setErrorMessage(result.message);
      return;
    }

    const parsed = parseLibrarianOutput(result.text, mode);
    if (!parsed.valid || !parsed.draft) {
      setErrorMessage(parsed.errorSummary ?? 'Failed to parse AI Research Librarian output.');
      return;
    }
    setParsedDraft(parsed.draft);
  };

  const handleSaveDraft = () => {
    if (!parsedDraft) return;
    const reference = createReferenceFromLibrarianDraft(parsedDraft, {
      collectionIds: activeCollectionId ? [activeCollectionId] : [],
    });
    onSaveReference(reference);
    setParsedDraft(null);
    setStreamPreview('');
    onClose();
  };

  return (
    <div
      data-testid="zot-ai-drawer"
      role="dialog"
      aria-label="AI Research Librarian"
      className="fixed inset-y-0 right-0 z-30 flex w-full max-w-lg flex-col border-l border-[var(--zot-border)] bg-[var(--zot-surface)]"
      style={{ boxShadow: 'var(--zot-shadow-drawer)' }}
    >
      {/* Header with Nimi model pill mounted ONLY inside this drawer */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--zot-border)] bg-[var(--zot-sidebar)] px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0 text-[var(--zot-accent)]" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--zot-text)] truncate">
              AI Research Librarian
            </h2>
            <p className="text-[11px] text-[var(--zot-muted)] truncate">
              Grounded in {activeCollectionName} ({groundedReferences.length} items)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <nimi-model-pill slot-id={SLOT_RESEARCH_LIBRARIAN} />
          <button
            type="button"
            aria-label="Close AI Research Librarian"
            onClick={onClose}
            className="rounded p-1 text-[var(--zot-muted)] hover:bg-[var(--zot-surface-hover)] hover:text-[var(--zot-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-1.5 border-b border-[var(--zot-border)] bg-[var(--zot-bg)] p-2.5">
        <button
          type="button"
          onClick={() => {
            setMode('literature-review');
            setErrorMessage(null);
            setParsedDraft(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-2 text-xs font-medium transition cursor-pointer ${
            mode === 'literature-review'
              ? 'border-[var(--zot-accent)] bg-[var(--zot-accent-soft)] text-[var(--zot-accent)]'
              : 'border-[var(--zot-border)] bg-[var(--zot-surface)] text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
          }`}
        >
          <BookMarked className="h-3.5 w-3.5" />
          <span>Literature Review & Gaps</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode('parse-citation');
            setErrorMessage(null);
            setParsedDraft(null);
          }}
          className={`flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-2 text-xs font-medium transition cursor-pointer ${
            mode === 'parse-citation'
              ? 'border-[var(--zot-accent)] bg-[var(--zot-accent-soft)] text-[var(--zot-accent)]'
              : 'border-[var(--zot-border)] bg-[var(--zot-surface)] text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)]'
          }`}
        >
          <FileSearch className="h-3.5 w-3.5" />
          <span>Parse Citation / Abstract</span>
        </button>
      </div>

      {/* Prompt & Output body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="zot-ai-prompt-input"
            className="text-[11px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]"
          >
            {mode === 'literature-review'
              ? 'Synthesis Question'
              : 'Raw Citation String or Abstract'}
          </label>
          <button
            type="button"
            data-testid="zot-ai-sample-btn"
            onClick={handleLoadSample}
            className="rounded border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--zot-text-secondary)] hover:border-[var(--zot-accent)] hover:text-[var(--zot-accent)] cursor-pointer"
          >
            Load Sample Prompt
          </button>
        </div>

        <textarea
          id="zot-ai-prompt-input"
          data-testid="zot-ai-input"
          rows={5}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === 'literature-review'
              ? 'Ask for a synthesis comparing mechanisms, trade-offs, and open research gaps across this collection…'
              : 'Paste a messy bibliography entry, DOI snippet, or paper abstract to extract structured Zotero metadata…'
          }
          className="w-full rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] p-2.5 text-xs leading-relaxed text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
        />

        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--zot-muted)]">
            AI output is generated by your Nimi model — verify citations against primary sources.
          </p>
          <button
            type="button"
            data-testid="zot-ai-generate-btn"
            onClick={() => void handleGenerate()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--zot-accent)] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--zot-accent-hover)] cursor-pointer"
          >
            {running ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>{mode === 'literature-review' ? 'Synthesize' : 'Parse Reference'}</span>
              </>
            )}
          </button>
        </div>

        {errorMessage && (
          <div
            data-testid="zot-ai-error"
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {running && (
          <div className="space-y-2 rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] p-3">
            <div className="flex items-center gap-2 text-xs font-medium text-[var(--zot-accent)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Streaming from Nimi Runtime…</span>
            </div>
            {streamPreview && (
              <pre className="max-h-48 overflow-auto font-mono text-[11px] text-[var(--zot-text-secondary)] whitespace-pre-wrap">
                {streamPreview}
              </pre>
            )}
          </div>
        )}

        {/* Validated Structured Draft Preview */}
        {parsedDraft && !running && (
          <div className="space-y-3 rounded-lg border border-emerald-600/35 bg-[var(--zot-bg)] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                {parsedDraft.kind === 'literature-review'
                  ? 'Literature Review Memo Ready'
                  : 'Structured Reference Ready'}
              </span>
              <span className="rounded bg-[var(--zot-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--zot-muted)]">
                {parsedDraft.kind === 'literature-review'
                  ? `${parsedDraft.researchGaps.length} gaps · ${parsedDraft.citedKeys.length} refs`
                  : ZOT_ITEM_TYPE_LABELS[parsedDraft.itemType]}
              </span>
            </div>

            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-[var(--zot-text)]">{parsedDraft.title}</h3>
              {parsedDraft.kind === 'literature-review' ? (
                <>
                  <p className="text-xs text-[var(--zot-text-secondary)]">{parsedDraft.summary}</p>
                  <div className="max-h-48 overflow-y-auto rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] p-2.5 text-xs leading-relaxed text-[var(--zot-text)] whitespace-pre-wrap">
                    {parsedDraft.synthesisMarkdown}
                  </div>
                  {parsedDraft.researchGaps.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--zot-muted)]">
                        Identified Research Gaps
                      </span>
                      <ul className="space-y-1">
                        {parsedDraft.researchGaps.map((g, idx) => (
                          <li
                            key={`${g.gap}-${idx}`}
                            className="rounded border-l-2 border-[var(--zot-accent)] bg-[var(--zot-surface)] px-2 py-1 text-[11px]"
                          >
                            <span className="font-semibold text-[var(--zot-text)]">{g.gap}</span>
                            {g.rationale && (
                              <span className="text-[var(--zot-text-secondary)]">
                                {' '}
                                — {g.rationale}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-1 rounded border border-[var(--zot-border)] bg-[var(--zot-surface)] p-2.5 text-xs">
                  <p className="text-[var(--zot-text-secondary)]">
                    <span className="font-semibold text-[var(--zot-text)]">Creators:</span>{' '}
                    {formatCreatorColumn(parsedDraft.creators)}
                  </p>
                  <p className="text-[var(--zot-text-secondary)]">
                    <span className="font-semibold text-[var(--zot-text)]">Venue / Year:</span>{' '}
                    {[parsedDraft.venue, parsedDraft.year].filter(Boolean).join(' · ') || '—'}
                  </p>
                  {parsedDraft.doi && (
                    <p className="font-mono text-[11px] text-[var(--zot-link)]">
                      DOI: {parsedDraft.doi}
                    </p>
                  )}
                  {parsedDraft.abstractNote && (
                    <p className="pt-1 text-[11px] leading-relaxed text-[var(--zot-text-secondary)]">
                      {parsedDraft.abstractNote}
                    </p>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-1 pt-1">
                {parsedDraft.tags.map((t) => (
                  <span
                    key={t}
                    className="rounded-full border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2 py-0.5 text-[10px] text-[var(--zot-text-secondary)]"
                  >
                    #{t}
                  </span>
                ))}
              </div>
            </div>

            <button
              type="button"
              data-testid="zot-ai-save-btn"
              onClick={handleSaveDraft}
              className="w-full rounded-md bg-[var(--zot-accent)] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[var(--zot-accent-hover)] cursor-pointer"
            >
              {parsedDraft.kind === 'literature-review'
                ? 'Save Synthesis Note to Library'
                : 'Save Structured Reference to Library'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
