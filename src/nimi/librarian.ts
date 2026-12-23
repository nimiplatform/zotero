import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk/app';
import { createZotId, generateCiteKey, parseSingleCreatorName } from '@/core/bibtex';
import { formatInTextCitation } from '@/core/citations';
import { scrubZoteroSecrets } from '@/core/zotero-api';
import type {
  ZotAnnotation,
  ZotCreator,
  ZotHighlightColor,
  ZotItemType,
  ZotReference,
} from '@/core/types';
import { ZOT_ITEM_TYPES } from '@/core/types';
import { ZOTERO_AI_MAX_TOKENS } from './runtime';

export { ZOTERO_AI_MAX_TOKENS };

export type LibrarianMode = 'literature-review' | 'parse-citation';

export const SAMPLE_LITERATURE_REVIEW_PROMPT =
  'Synthesize a concise literature review across the papers in my active collection, comparing core mechanisms, identifying tensions or methodological limitations, and highlighting 2–3 concrete open research gaps with inline (Author, Year) citations.';

export const SAMPLE_PARSE_CITATION_PROMPT =
  'Parse this citation and abstract into a structured Zotero reference:\n\nBrewer, E. (2012). CAP Twelve Years Later: How the "Rules" Have Changed. Computer, 45(2), 23–29. DOI: 10.1109/MC.2012.37. Abstract: The CAP theorem asserts that any networked shared-data system can have at most two of three desirable properties—consistency, availability, and partition tolerance. Twelve years later, designers should treat partitions as rare recovery events and optimize latency and consistency tradeoffs explicitly rather than accepting a binary choice.';

export interface LibrarianLiteratureReviewDraft {
  readonly kind: 'literature-review';
  readonly title: string;
  readonly summary: string;
  readonly synthesisMarkdown: string;
  readonly citedKeys: readonly string[];
  readonly researchGaps: readonly {
    readonly gap: string;
    readonly rationale: string;
  }[];
  readonly tags: readonly string[];
}

export interface LibrarianParsedReferenceDraft {
  readonly kind: 'reference';
  readonly itemType: ZotItemType;
  readonly title: string;
  readonly creators: readonly ZotCreator[];
  readonly year: number | null;
  readonly venue: string;
  readonly publisher?: string;
  readonly volume?: string;
  readonly issue?: string;
  readonly pages?: string;
  readonly doi?: string;
  readonly arxivId?: string;
  readonly url?: string;
  readonly isbn?: string;
  readonly abstractNote: string;
  readonly tags: readonly string[];
  readonly noteSummary?: string;
}

export type LibrarianDraft = LibrarianLiteratureReviewDraft | LibrarianParsedReferenceDraft;

export interface ParsedLibrarianResult {
  readonly valid: boolean;
  readonly draft: LibrarianDraft | null;
  readonly errorSummary: string | null;
}

const VALID_ITEM_TYPES = new Set<ZotItemType>(ZOT_ITEM_TYPES);

/**
 * Extracts a JSON object payload from fenced ```json blocks or mixed prose output.
 */
export function extractFencedJson(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fencedMatches = [...trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (const match of fencedMatches) {
    const inner = match[1]?.trim();
    if (inner && inner.startsWith('{') && inner.endsWith('}')) {
      return inner;
    }
  }
  for (const match of fencedMatches) {
    const inner = match[1]?.trim();
    if (inner) {
      const first = inner.indexOf('{');
      const last = inner.lastIndexOf('}');
      if (first !== -1 && last > first) {
        return inner.slice(first, last + 1);
      }
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return null;
}

function repairControlCharsInJsonStrings(jsonText: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < jsonText.length; i += 1) {
    const ch = jsonText[i]!;
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }
  return out;
}

function parseJsonObjectLenient(rawText: string): Record<string, unknown> | null {
  const candidates: string[] = [];
  const extracted = extractFencedJson(rawText);
  if (extracted) {
    candidates.push(extracted);
    candidates.push(repairControlCharsInJsonStrings(extracted));
  }
  const trimmed = rawText.trim();
  if (trimmed && trimmed !== extracted) {
    candidates.push(trimmed);
    candidates.push(repairControlCharsInJsonStrings(trimmed));
  }

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

/**
 * Builds grounded prompts for Literature Review & Research Gaps synthesis using
 * the active collection's references and exact inline (Author, Year) citations.
 */
export function buildLiteratureReviewMessages(
  userPrompt: string,
  collectionName: string,
  references: readonly ZotReference[],
  activeApiKey?: string | null,
): readonly NimiLocalAppTextMessage[] {
  const groundedRefs = references.slice(0, 14).map((ref) => ({
    citeKey: ref.citeKey,
    inText: formatInTextCitation(ref),
    title: scrubZoteroSecrets(ref.title, activeApiKey),
    authors: ref.creators.map((c) => `${c.firstName} ${c.lastName}`.trim()),
    year: ref.year,
    venue: ref.venue,
    doi: ref.doi ?? null,
    tags: ref.tags,
    abstract: scrubZoteroSecrets(ref.abstractNote.slice(0, 320), activeApiKey),
    highlights: ref.annotations
      .slice(0, 2)
      .map((a) => scrubZoteroSecrets(`${a.quote} (${a.page})`, activeApiKey)),
    attachments: (ref.attachments ?? []).slice(0, 2).map((att) => ({
      filename: att.filename,
      contentType: att.contentType,
      ...(att.textExcerpt
        ? { excerpt: scrubZoteroSecrets(att.textExcerpt.slice(0, 240), activeApiKey) }
        : {}),
    })),
  }));

  const systemPrompt = [
    'You are the Zotero AI Research Librarian.',
    'Synthesize an incisive, publication-grade literature review and open research-gap analysis grounded strictly in the provided Zotero collection.',
    'Cite sources inline using the exact `(Author, Year)` strings provided in the collection context (e.g., `(Lamport, 1978)`, `(Vaswani et al., 2017)`). Do NOT fabricate papers or DOIs not present in the context.',
    'Return ONLY a strict ```json``` fenced block matching this exact JSON object schema:',
    '{',
    '  "kind": "literature-review",',
    '  "title": "Literature Synthesis: <Concise Topic>",',
    '  "summary": "1-2 sentence executive takeaway citing key papers.",',
    '  "synthesisMarkdown": "## Themes & Core Mechanisms\\n...citing (Author, Year)...\\n\\n## Tensions & Trade-Offs\\n...\\n\\n## Research Agenda\\n...",',
    '  "citedKeys": ["lamport1978time", "ongaro2014search"],',
    '  "researchGaps": [',
    '    { "gap": "Concise research gap title", "rationale": "Why existing cited papers leave this open, citing (Author, Year)." }',
    '  ],',
    '  "tags": ["literature-review", "synthesis"]',
    '}',
    'Escape newlines inside JSON strings as \\n.',
  ].join('\n');

  const safePrompt = scrubZoteroSecrets(userPrompt.trim(), activeApiKey);
  const userMessage = [
    `Active Collection: ${collectionName}`,
    '',
    `Researcher Request:\n${safePrompt}`,
    '',
    `Grounded Collection References (${groundedRefs.length}):\n${JSON.stringify(groundedRefs, null, 2)}`,
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userMessage },
  ];
}

/**
 * Builds prompts for Parse Raw Citation / Abstract into Structured Reference.
 */
export function buildParseCitationMessages(
  rawInput: string,
  collectionName: string,
  activeApiKey?: string | null,
): readonly NimiLocalAppTextMessage[] {
  const systemPrompt = [
    'You are the Zotero AI Research Librarian & Bibliographic Metadata Parser.',
    'Parse the user-supplied raw citation string, reference snippet, or paper abstract into a clean structured Zotero reference.',
    'Return ONLY a strict ```json``` fenced block matching this exact JSON object schema:',
    '{',
    '  "kind": "reference",',
    '  "itemType": "journalArticle",',
    '  "title": "Exact Clean Title",',
    '  "creators": [',
    '    { "firstName": "Eric", "lastName": "Brewer", "role": "author" }',
    '  ],',
    '  "year": 2012,',
    '  "venue": "Computer",',
    '  "publisher": "IEEE",',
    '  "volume": "45",',
    '  "issue": "2",',
    '  "pages": "23-29",',
    '  "doi": "10.1109/MC.2012.37",',
    '  "arxivId": "",',
    '  "url": "",',
    '  "isbn": "",',
    '  "abstractNote": "Clean concise abstract.",',
    '  "tags": ["distributed-systems", "cap-theorem"],',
    '  "noteSummary": "Optional 1-2 sentence scholarly reading takeaway."',
    '}',
    'Allowed itemType values: journalArticle, conferencePaper, book, preprint, thesis, webpage.',
    'Omit or leave empty any metadata field not evidenced by the input. Escape newlines as \\n.',
  ].join('\n');

  const safeInput = scrubZoteroSecrets(rawInput.trim(), activeApiKey);
  const userMessage = [
    `Target Collection: ${collectionName}`,
    '',
    `Raw Citation / Abstract Input:\n${safeInput}`,
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userMessage },
  ];
}

function normalizeCreators(raw: unknown): ZotCreator[] {
  if (!Array.isArray(raw)) return [];
  const out: ZotCreator[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const parsed = parseSingleCreatorName(item, 'author');
      if (parsed) out.push(parsed);
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const role: 'author' | 'editor' = obj.role === 'editor' ? 'editor' : 'author';
    const lastName = typeof obj.lastName === 'string' ? obj.lastName.trim() : '';
    const firstName = typeof obj.firstName === 'string' ? obj.firstName.trim() : '';
    if (lastName) {
      out.push({ firstName, lastName, role });
    } else if (typeof obj.name === 'string') {
      const parsed = parseSingleCreatorName(obj.name, role);
      if (parsed) out.push(parsed);
    }
  }
  return out;
}

function normalizeTags(raw: unknown, fallback: readonly string[]): string[] {
  const arr = Array.isArray(raw) ? raw : [];
  const tags = Array.from(
    new Set(
      arr
        .filter((t): t is string => typeof t === 'string')
        .map((t) => t.trim().replace(/^#+/, ''))
        .filter((t) => t.length > 0 && t.length <= 36),
    ),
  ).slice(0, 8);
  return tags.length > 0 ? tags : [...fallback];
}

/**
 * Parses and validates the AI Research Librarian JSON response for either mode.
 */
export function parseLibrarianOutput(
  rawText: string,
  expectedMode?: LibrarianMode,
): ParsedLibrarianResult {
  const obj = parseJsonObjectLenient(rawText);
  if (!obj) {
    return {
      valid: false,
      draft: null,
      errorSummary:
        'Could not locate a valid structured JSON payload in the AI Research Librarian response. Please retry.',
    };
  }

  const rawKind = typeof obj.kind === 'string' ? obj.kind.trim().toLowerCase() : '';
  const isReview =
    rawKind === 'literature-review' ||
    rawKind === 'synthesis' ||
    (expectedMode === 'literature-review' &&
      rawKind !== 'reference' &&
      (typeof obj.synthesisMarkdown === 'string' || Array.isArray(obj.researchGaps)));

  if (isReview) {
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    const synthesisMarkdown =
      typeof obj.synthesisMarkdown === 'string'
        ? obj.synthesisMarkdown.trim()
        : typeof obj.synthesis === 'string'
          ? obj.synthesis.trim()
          : '';
    const summary =
      typeof obj.summary === 'string' && obj.summary.trim()
        ? obj.summary.trim()
        : synthesisMarkdown.slice(0, 180);

    const researchGaps: { gap: string; rationale: string }[] = [];
    if (Array.isArray(obj.researchGaps)) {
      for (const g of obj.researchGaps) {
        if (typeof g === 'string' && g.trim()) {
          researchGaps.push({ gap: g.trim(), rationale: '' });
        } else if (g && typeof g === 'object') {
          const go = g as Record<string, unknown>;
          const gap = typeof go.gap === 'string' ? go.gap.trim() : '';
          const rationale = typeof go.rationale === 'string' ? go.rationale.trim() : '';
          if (gap) researchGaps.push({ gap, rationale });
        }
      }
    }

    if (!title || (!synthesisMarkdown && researchGaps.length === 0)) {
      return {
        valid: false,
        draft: null,
        errorSummary:
          'Literature review JSON must include a non-empty `title` and `synthesisMarkdown` or `researchGaps`.',
      };
    }

    const citedKeys = Array.isArray(obj.citedKeys)
      ? obj.citedKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
      : [];

    return {
      valid: true,
      draft: {
        kind: 'literature-review',
        title,
        summary,
        synthesisMarkdown:
          synthesisMarkdown ||
          researchGaps.map((g) => `- **${g.gap}**: ${g.rationale}`).join('\n'),
        citedKeys,
        researchGaps,
        tags: normalizeTags(obj.tags, ['literature-review', 'ai-synthesis']),
      },
      errorSummary: null,
    };
  }

  // Structured Reference mode
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) {
    return {
      valid: false,
      draft: null,
      errorSummary: 'Parsed reference JSON must include a non-empty `title`.',
    };
  }

  const rawType = typeof obj.itemType === 'string' ? obj.itemType.trim() : 'journalArticle';
  const itemType: ZotItemType = VALID_ITEM_TYPES.has(rawType as ZotItemType)
    ? (rawType as ZotItemType)
    : 'journalArticle';

  const creators = normalizeCreators(obj.creators ?? obj.authors);
  let year: number | null = null;
  if (typeof obj.year === 'number' && Number.isFinite(obj.year)) {
    year = Math.floor(obj.year);
  } else if (typeof obj.year === 'string') {
    const m = obj.year.match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
    if (m) year = Number.parseInt(m[1]!, 10);
  }

  const optStr = (val: unknown): string | undefined =>
    typeof val === 'string' && val.trim() ? val.trim() : undefined;

  const doi = optStr(obj.doi)?.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  const arxivId = optStr(obj.arxivId)?.replace(/^arxiv:/i, '');

  return {
    valid: true,
    draft: {
      kind: 'reference',
      itemType,
      title,
      creators,
      year,
      venue: optStr(obj.venue) ?? optStr(obj.journal) ?? optStr(obj.publisher) ?? '',
      ...(optStr(obj.publisher) ? { publisher: optStr(obj.publisher) } : {}),
      ...(optStr(obj.volume) ? { volume: optStr(obj.volume) } : {}),
      ...(optStr(obj.issue) ? { issue: optStr(obj.issue) } : {}),
      ...(optStr(obj.pages) ? { pages: optStr(obj.pages) } : {}),
      ...(doi ? { doi } : {}),
      ...(arxivId ? { arxivId } : {}),
      ...(optStr(obj.url) ? { url: optStr(obj.url) } : {}),
      ...(optStr(obj.isbn) ? { isbn: optStr(obj.isbn) } : {}),
      abstractNote: optStr(obj.abstractNote) ?? optStr(obj.abstract) ?? '',
      tags: normalizeTags(obj.tags, ['ai-parsed']),
      ...(optStr(obj.noteSummary) ? { noteSummary: optStr(obj.noteSummary) } : {}),
    },
    errorSummary: null,
  };
}

/**
 * Converts a validated LibrarianDraft (either Literature Review Memo or Parsed Reference)
 * into a ready-to-save ZotReference item so 1-click Save inserts it into the library
 * and increments the total library item count.
 */
export function createReferenceFromLibrarianDraft(
  draft: LibrarianDraft,
  options: { readonly collectionIds?: readonly string[]; readonly now?: Date } = {},
): ZotReference {
  const now = options.now ?? new Date();
  const iso = now.toISOString();
  const collectionIds = [...(options.collectionIds ?? [])];

  if (draft.kind === 'literature-review') {
    const creators: ZotCreator[] = [
      { firstName: 'Zotero', lastName: 'Research Synthesis', role: 'author' },
    ];
    const year = now.getUTCFullYear();
    const annotations: ZotAnnotation[] = draft.researchGaps.map((gap, idx) => {
      const colors: readonly ZotHighlightColor[] = ['red', 'purple', 'yellow', 'blue', 'green'];
      return {
        id: createZotId('ann'),
        color: colors[idx % colors.length]!,
        page: `Gap #${idx + 1}`,
        quote: gap.gap,
        comment: gap.rationale || 'Open research gap identified during synthesis.',
        createdAt: iso,
      };
    });

    const gapSection =
      draft.researchGaps.length > 0
        ? `\n\n### Open Research Gaps\n${draft.researchGaps
            .map((g, i) => `${i + 1}. **${g.gap}** — ${g.rationale}`)
            .join('\n')}`
        : '';

    return {
      id: createZotId('ref'),
      citeKey: generateCiteKey(creators, year, draft.title),
      itemType: 'preprint',
      title: draft.title,
      creators,
      year,
      venue: 'Zotero Literature Synthesis Memo',
      abstractNote: draft.summary,
      collectionIds,
      tags: [...draft.tags],
      notes: [
        {
          id: createZotId('note'),
          title: draft.title,
          content: `${draft.synthesisMarkdown}${gapSection}`,
          createdAt: iso,
          updatedAt: iso,
          aiGenerated: true,
        },
      ],
      annotations,
      starred: false,
      dateAdded: iso,
      dateModified: iso,
    };
  }

  return {
    id: createZotId('ref'),
    citeKey: generateCiteKey(draft.creators, draft.year, draft.title),
    itemType: draft.itemType,
    title: draft.title,
    creators: draft.creators.map((c) => ({ ...c })),
    year: draft.year,
    venue: draft.venue,
    ...(draft.publisher ? { publisher: draft.publisher } : {}),
    ...(draft.volume ? { volume: draft.volume } : {}),
    ...(draft.issue ? { issue: draft.issue } : {}),
    ...(draft.pages ? { pages: draft.pages } : {}),
    ...(draft.doi ? { doi: draft.doi } : {}),
    ...(draft.arxivId ? { arxivId: draft.arxivId } : {}),
    ...(draft.url ? { url: draft.url } : {}),
    ...(draft.isbn ? { isbn: draft.isbn } : {}),
    abstractNote: draft.abstractNote,
    collectionIds,
    tags: [...draft.tags],
    notes: draft.noteSummary
      ? [
          {
            id: createZotId('note'),
            title: 'AI Parsed Reading Summary',
            content: draft.noteSummary,
            createdAt: iso,
            updatedAt: iso,
            aiGenerated: true,
          },
        ]
      : [],
    annotations: [],
    starred: false,
    dateAdded: iso,
    dateModified: iso,
  };
}
