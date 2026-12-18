import type { ZotCreator, ZotItemType, ZotReference } from './types';

export interface ParseImportOptions {
  readonly collectionIds?: readonly string[];
  readonly now?: Date;
}

export interface ImportResult {
  readonly format: 'bibtex' | 'csl-json' | 'ris';
  readonly items: readonly ZotReference[];
  readonly warnings: readonly string[];
}

let idCounter = 1;

export function createZotId(prefix = 'zot'): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'in',
  'of',
  'on',
  'for',
  'to',
  'and',
  'with',
  'by',
  'from',
  'into',
  'at',
]);

export function generateCiteKey(
  creators: readonly ZotCreator[],
  year: number | null,
  title: string,
): string {
  const firstAuthor = creators[0]?.lastName ?? 'anon';
  const authorPart =
    firstAuthor
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '') || 'anon';
  const yearPart = year ? String(year) : 'nd';
  const words = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const titleWord = words.find((w) => !STOP_WORDS.has(w) && w.length >= 2) ?? words[0] ?? 'ref';
  return `${authorPart}${yearPart}${titleWord}`;
}

const LATEX_ACCENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\\"\{?a\}?/g, 'ä'],
  [/\\"\{?o\}?/g, 'ö'],
  [/\\"\{?u\}?/g, 'ü'],
  [/\\"\{?e\}?/g, 'ë'],
  [/\\"\{?i\}?/g, 'ï'],
  [/\\"\{?A\}?/g, 'Ä'],
  [/\\"\{?O\}?/g, 'Ö'],
  [/\\"\{?U\}?/g, 'Ü'],
  [/\\'\{?a\}?/g, 'á'],
  [/\\'\{?e\}?/g, 'é'],
  [/\\'\{?i\}?/g, 'í'],
  [/\\'\{?o\}?/g, 'ó'],
  [/\\'\{?u\}?/g, 'ú'],
  [/\\'\{?c\}?/g, 'ć'],
  [/\\'\{?E\}?/g, 'É'],
  [/\\`\{?a\}?/g, 'à'],
  [/\\`\{?e\}?/g, 'è'],
  [/\\`\{?o\}?/g, 'ò'],
  [/\\`\{?u\}?/g, 'ù'],
  [/\\\^\{?a\}?/g, 'â'],
  [/\\\^\{?e\}?/g, 'ê'],
  [/\\\^\{?i\}?/g, 'î'],
  [/\\\^\{?o\}?/g, 'ô'],
  [/\\\^\{?u\}?/g, 'û'],
  [/\\~\{?n\}?/g, 'ñ'],
  [/\\~\{?a\}?/g, 'ã'],
  [/\\~\{?o\}?/g, 'õ'],
  [/\\c\{c\}/g, 'ç'],
  [/\\c\{C\}/g, 'Ç'],
  [/\\ss\b/g, 'ß'],
  [/\\&/g, '&'],
  [/\\%/g, '%'],
  [/\\_/g, '_'],
  [/---/g, '—'],
  [/--/g, '–'],
];

export function decodeLatexText(raw: string): string {
  let out = raw;
  for (const [pattern, replacement] of LATEX_ACCENTS) {
    out = out.replace(pattern, replacement);
  }
  // Strip protective BibTeX braces while preserving inner characters
  out = out.replace(/[{}]/g, '');
  return out.replace(/\s+/g, ' ').trim();
}

export function encodeBibTeXText(text: string): string {
  return text
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/\r?\n/g, ' ')
    .trim();
}

/**
 * Splits a BibTeX author list on top-level `and` separators (ignoring `and` inside `{...}`),
 * and parses both `Last, First` and `First Last` name conventions.
 */
export function parseBibTeXCreators(
  raw: string,
  role: 'author' | 'editor' = 'author',
): ZotCreator[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  const src = raw.trim();

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0) {
      const slice = src.slice(i);
      const match = slice.match(/^\s+and\s+/i);
      if (match) {
        parts.push(src.slice(start, i));
        i += match[0].length - 1;
        start = i + 1;
      }
    }
  }
  if (start < src.length) {
    parts.push(src.slice(start));
  }

  return parts
    .map((chunk) => parseSingleCreatorName(decodeLatexText(chunk), role))
    .filter((c): c is ZotCreator => Boolean(c));
}

const NAME_PARTICLES = new Set([
  'van',
  'von',
  'de',
  'del',
  'della',
  'der',
  'den',
  'da',
  'di',
  'la',
  'le',
  'du',
  'st.',
]);

export function parseSingleCreatorName(
  raw: string,
  role: 'author' | 'editor' = 'author',
): ZotCreator | null {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  if (cleaned.includes(',')) {
    const [last, ...rest] = cleaned.split(',');
    const lastName = (last ?? '').trim();
    const firstName = rest.join(' ').trim();
    if (!lastName && !firstName) return null;
    return { firstName, lastName: lastName || firstName, role };
  }

  const tokens = cleaned.split(' ');
  if (tokens.length === 1) {
    return { firstName: '', lastName: tokens[0]!, role };
  }

  // Group lowercase noble particles with surname (e.g., "Peter van Hardenberg")
  let splitIdx = tokens.length - 1;
  while (splitIdx > 1 && NAME_PARTICLES.has(tokens[splitIdx - 1]!.toLowerCase())) {
    splitIdx -= 1;
  }

  return {
    firstName: tokens.slice(0, splitIdx).join(' '),
    lastName: tokens.slice(splitIdx).join(' '),
    role,
  };
}

function mapBibTeXEntryType(rawType: string, fields: Record<string, string>): ZotItemType {
  const t = rawType.toLowerCase();
  if (t === 'article') return 'journalArticle';
  if (t === 'inproceedings' || t === 'conference' || t === 'proceedings') return 'conferencePaper';
  if (t === 'book' || t === 'inbook' || t === 'incollection' || t === 'booklet') return 'book';
  if (t === 'phdthesis' || t === 'mastersthesis') return 'thesis';
  if (t === 'online' || t === 'electronic' || t === 'www') return 'webpage';
  if (t === 'unpublished' || t === 'techreport') return 'preprint';
  if (fields.eprint || fields.archiveprefix || /arxiv/i.test(fields.journal ?? fields.url ?? '')) {
    return 'preprint';
  }
  if (fields.url && !fields.journal && !fields.booktitle) {
    return 'webpage';
  }
  return 'preprint';
}

function mapZotTypeToBibTeX(itemType: ZotItemType): string {
  switch (itemType) {
    case 'journalArticle':
      return 'article';
    case 'conferencePaper':
      return 'inproceedings';
    case 'book':
      return 'book';
    case 'thesis':
      return 'phdthesis';
    case 'webpage':
      return 'online';
    case 'preprint':
    default:
      return 'misc';
  }
}

function parseBibTeXValue(
  input: string,
  startPos: number,
  macros: Readonly<Record<string, string>>,
): { value: string; nextPos: number } {
  const segments: string[] = [];
  let pos = startPos;

  const skipWs = () => {
    while (pos < input.length && /\s/.test(input[pos]!)) pos += 1;
  };

  while (pos < input.length) {
    skipWs();
    if (pos >= input.length) break;

    const ch = input[pos]!;
    if (ch === '{') {
      let depth = 0;
      const start = pos + 1;
      pos += 1;
      depth = 1;
      while (pos < input.length && depth > 0) {
        if (input[pos] === '\\' && pos + 1 < input.length) {
          pos += 2;
          continue;
        }
        if (input[pos] === '{') depth += 1;
        else if (input[pos] === '}') depth -= 1;
        pos += 1;
      }
      segments.push(input.slice(start, Math.max(start, pos - 1)));
    } else if (ch === '"') {
      let depth = 0;
      const start = pos + 1;
      pos += 1;
      while (pos < input.length) {
        if (input[pos] === '\\' && pos + 1 < input.length) {
          pos += 2;
          continue;
        }
        if (input[pos] === '{') depth += 1;
        else if (input[pos] === '}') depth = Math.max(0, depth - 1);
        else if (input[pos] === '"' && depth === 0) {
          pos += 1;
          break;
        }
        pos += 1;
      }
      segments.push(input.slice(start, Math.max(start, pos - 1)));
    } else {
      const start = pos;
      while (pos < input.length && !/[,})\s#]/.test(input[pos]!)) {
        pos += 1;
      }
      const token = input.slice(start, pos).trim();
      if (token) {
        const macroVal = macros[token.toLowerCase()];
        segments.push(macroVal !== undefined ? macroVal : token);
      }
    }

    skipWs();
    if (input[pos] === '#') {
      pos += 1;
      continue;
    }
    break;
  }

  return { value: segments.join(''), nextPos: pos };
}

function extractArxivId(fields: Record<string, string>): string | undefined {
  const eprint = fields.eprint?.trim();
  if (eprint && (!fields.archiveprefix || /arxiv/i.test(fields.archiveprefix))) {
    return eprint.replace(/^arxiv:/i, '');
  }
  const url = fields.url ?? '';
  const urlMatch = url.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i);
  if (urlMatch) return urlMatch[1];
  const note = fields.note ?? fields.howpublished ?? '';
  const noteMatch = note.match(/arxiv[:\s]+([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i);
  if (noteMatch) return noteMatch[1];
  return undefined;
}

/**
 * Parses a BibTeX (.bib) document into structured Zotero references.
 */
export function parseBibTeX(
  input: string,
  options: ParseImportOptions = {},
): readonly ZotReference[] {
  const nowIso = (options.now ?? new Date()).toISOString();
  const collectionIds = [...(options.collectionIds ?? [])];
  const macros: Record<string, string> = {
    jan: 'January',
    feb: 'February',
    mar: 'March',
    apr: 'April',
    may: 'May',
    jun: 'June',
    jul: 'July',
    aug: 'August',
    sep: 'September',
    oct: 'October',
    nov: 'November',
    dec: 'December',
  };

  const results: ZotReference[] = [];
  let pos = 0;

  while (pos < input.length) {
    const atIdx = input.indexOf('@', pos);
    if (atIdx === -1) break;
    pos = atIdx + 1;

    const typeStart = pos;
    while (pos < input.length && /[a-zA-Z0-9_-]/.test(input[pos]!)) pos += 1;
    const entryType = input.slice(typeStart, pos).toLowerCase();

    while (pos < input.length && /\s/.test(input[pos]!)) pos += 1;
    const openDelim = input[pos];
    if (openDelim !== '{' && openDelim !== '(') {
      continue;
    }
    const closeDelim = openDelim === '{' ? '}' : ')';
    pos += 1;

    // Locate balanced end of this entry
    let depth = 1;
    const bodyStart = pos;
    let inQuotes = false;
    while (pos < input.length && depth > 0) {
      const ch = input[pos]!;
      if (ch === '\\' && pos + 1 < input.length) {
        pos += 2;
        continue;
      }
      if (ch === '"' && depth === 1) {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (ch === openDelim || ch === '{') depth += 1;
        else if (ch === closeDelim || ch === '}') depth -= 1;
      }
      pos += 1;
    }
    const body = input.slice(bodyStart, Math.max(bodyStart, pos - 1));

    if (!entryType || entryType === 'comment' || entryType === 'preamble') {
      continue;
    }

    if (entryType === 'string') {
      const eq = body.indexOf('=');
      if (eq !== -1) {
        const key = body.slice(0, eq).trim().toLowerCase();
        const { value } = parseBibTeXValue(body, eq + 1, macros);
        if (key) macros[key] = value;
      }
      continue;
    }

    // Parse citation key up to first comma
    const commaIdx = body.indexOf(',');
    if (commaIdx === -1) continue;
    const rawCiteKey = body.slice(0, commaIdx).trim();

    const fields: Record<string, string> = {};
    let fPos = commaIdx + 1;
    while (fPos < body.length) {
      while (fPos < body.length && /[\s,]/.test(body[fPos]!)) fPos += 1;
      if (fPos >= body.length) break;

      const nameStart = fPos;
      while (fPos < body.length && /[a-zA-Z0-9_-]/.test(body[fPos]!)) fPos += 1;
      const fieldName = body.slice(nameStart, fPos).trim().toLowerCase();

      while (fPos < body.length && /\s/.test(body[fPos]!)) fPos += 1;
      if (body[fPos] !== '=') {
        // Advance past malformed segment to next comma
        const nextComma = body.indexOf(',', fPos);
        if (nextComma === -1) break;
        fPos = nextComma + 1;
        continue;
      }
      fPos += 1;

      const { value, nextPos } = parseBibTeXValue(body, fPos, macros);
      fPos = nextPos;
      if (fieldName) {
        fields[fieldName] = value;
      }
    }

    const title = decodeLatexText(fields.title ?? '');
    if (!title) continue;

    const authors = fields.author ? parseBibTeXCreators(fields.author, 'author') : [];
    const editors = fields.editor ? parseBibTeXCreators(fields.editor, 'editor') : [];
    const creators = [...authors, ...editors];

    const yearMatch = (fields.year ?? fields.date ?? '').match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
    const year = yearMatch ? Number.parseInt(yearMatch[1]!, 10) : null;
    const itemType = mapBibTeXEntryType(entryType, fields);

    const venue = decodeLatexText(
      fields.journal ??
        fields.journaltitle ??
        fields.booktitle ??
        fields.school ??
        fields.institution ??
        fields.publisher ??
        fields.howpublished ??
        '',
    );
    const publisher = fields.publisher ? decodeLatexText(fields.publisher) : undefined;
    const doi = fields.doi
      ? decodeLatexText(fields.doi).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
      : undefined;
    const arxivId = extractArxivId(fields);
    const rawKeywords = fields.keywords ?? fields.tags ?? '';
    const tags = Array.from(
      new Set(
        rawKeywords
          .split(/[;,]/)
          .map((t) => decodeLatexText(t).trim())
          .filter(Boolean),
      ),
    );

    const citeKey = rawCiteKey || generateCiteKey(creators, year, title);

    results.push({
      id: createZotId('ref'),
      citeKey,
      itemType,
      title,
      creators,
      year,
      ...(fields.date ? { date: decodeLatexText(fields.date) } : {}),
      venue,
      ...(publisher && publisher !== venue ? { publisher } : {}),
      ...(fields.volume ? { volume: decodeLatexText(fields.volume) } : {}),
      ...(fields.number || fields.issue
        ? { issue: decodeLatexText(fields.number ?? fields.issue ?? '') }
        : {}),
      ...(fields.pages ? { pages: decodeLatexText(fields.pages) } : {}),
      ...(doi ? { doi } : {}),
      ...(arxivId ? { arxivId } : {}),
      ...(fields.url ? { url: fields.url.trim() } : {}),
      ...(fields.isbn ? { isbn: decodeLatexText(fields.isbn) } : {}),
      abstractNote: fields.abstract ? decodeLatexText(fields.abstract) : '',
      collectionIds,
      tags,
      notes: [],
      annotations: [],
      dateAdded: nowIso,
      dateModified: nowIso,
    });
  }

  return results;
}

/**
 * Formats a single Zotero reference as a valid BibTeX entry.
 */
export function formatItemBibTeX(item: ZotReference): string {
  const entryType = mapZotTypeToBibTeX(item.itemType);
  const key = item.citeKey || generateCiteKey(item.creators, item.year, item.title);
  const lines: string[] = [`@${entryType}{${key},`];

  const authors = item.creators.filter((c) => c.role === 'author');
  const editors = item.creators.filter((c) => c.role === 'editor');

  const formatCreatorList = (list: readonly ZotCreator[]) =>
    list
      .map((c) => (c.firstName ? `${c.lastName}, ${c.firstName}` : c.lastName))
      .join(' and ');

  lines.push(`  title = {${encodeBibTeXText(item.title)}},`);
  if (authors.length > 0) {
    lines.push(`  author = {${encodeBibTeXText(formatCreatorList(authors))}},`);
  }
  if (editors.length > 0) {
    lines.push(`  editor = {${encodeBibTeXText(formatCreatorList(editors))}},`);
  }
  if (item.year) {
    lines.push(`  year = {${item.year}},`);
  }

  if (item.venue) {
    if (item.itemType === 'journalArticle') {
      lines.push(`  journal = {${encodeBibTeXText(item.venue)}},`);
    } else if (item.itemType === 'conferencePaper') {
      lines.push(`  booktitle = {${encodeBibTeXText(item.venue)}},`);
    } else if (item.itemType === 'book') {
      lines.push(`  publisher = {${encodeBibTeXText(item.venue)}},`);
    } else if (item.itemType === 'thesis') {
      lines.push(`  school = {${encodeBibTeXText(item.venue)}},`);
    } else {
      lines.push(`  howpublished = {${encodeBibTeXText(item.venue)}},`);
    }
  }
  if (item.publisher && item.itemType !== 'book' && item.publisher !== item.venue) {
    lines.push(`  publisher = {${encodeBibTeXText(item.publisher)}},`);
  }
  if (item.volume) lines.push(`  volume = {${encodeBibTeXText(item.volume)}},`);
  if (item.issue) lines.push(`  number = {${encodeBibTeXText(item.issue)}},`);
  if (item.pages) lines.push(`  pages = {${encodeBibTeXText(item.pages.replace(/–/g, '--'))}},`);
  if (item.doi) lines.push(`  doi = {${item.doi}},`);
  if (item.arxivId) {
    lines.push(`  eprint = {${item.arxivId}},`);
    lines.push(`  archivePrefix = {arXiv},`);
  }
  if (item.isbn) lines.push(`  isbn = {${item.isbn}},`);
  if (item.url) lines.push(`  url = {${item.url}},`);
  if (item.tags.length > 0) {
    lines.push(`  keywords = {${encodeBibTeXText(item.tags.join(', '))}},`);
  }
  if (item.abstractNote.trim()) {
    lines.push(`  abstract = {${encodeBibTeXText(item.abstractNote)}},`);
  }

  // Remove trailing comma on last field
  if (lines.length > 1) {
    lines[lines.length - 1] = lines[lines.length - 1]!.replace(/,$/, '');
  }
  lines.push('}');
  return lines.join('\n');
}

export function serializeBibTeX(items: readonly ZotReference[]): string {
  return items.map((item) => formatItemBibTeX(item)).join('\n\n');
}

export interface CSLName {
  readonly family?: string;
  readonly given?: string;
  readonly literal?: string;
}

export interface CSLJsonItem {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly author?: readonly CSLName[];
  readonly editor?: readonly CSLName[];
  readonly issued?: { readonly 'date-parts'?: readonly (readonly (number | string)[])[] };
  readonly 'container-title'?: string;
  readonly publisher?: string;
  readonly volume?: string;
  readonly issue?: string;
  readonly page?: string;
  readonly DOI?: string;
  readonly URL?: string;
  readonly ISBN?: string;
  readonly abstract?: string;
  readonly keyword?: string;
  readonly note?: string;
}

function mapZotTypeToCSL(itemType: ZotItemType): string {
  switch (itemType) {
    case 'journalArticle':
      return 'article-journal';
    case 'conferencePaper':
      return 'paper-conference';
    case 'book':
      return 'book';
    case 'preprint':
      return 'article';
    case 'thesis':
      return 'thesis';
    case 'webpage':
      return 'webpage';
  }
}

function mapCSLTypeToZot(type: string, note?: string): ZotItemType {
  const t = type.toLowerCase();
  if (t === 'article-journal' || t === 'article-magazine') return 'journalArticle';
  if (t === 'paper-conference') return 'conferencePaper';
  if (t === 'book' || t === 'chapter') return 'book';
  if (t === 'thesis') return 'thesis';
  if (t === 'webpage' || t === 'post-weblog') return 'webpage';
  if (t === 'article' || t === 'manuscript' || t === 'report') return 'preprint';
  if (note && /arxiv:/i.test(note)) return 'preprint';
  return 'journalArticle';
}

export function serializeCSLJson(items: readonly ZotReference[]): string {
  const records: CSLJsonItem[] = items.map((item) => {
    const authors = item.creators
      .filter((c) => c.role === 'author')
      .map((c) => (c.firstName ? { family: c.lastName, given: c.firstName } : { literal: c.lastName }));
    const editors = item.creators
      .filter((c) => c.role === 'editor')
      .map((c) => (c.firstName ? { family: c.lastName, given: c.firstName } : { literal: c.lastName }));

    const record: Record<string, unknown> = {
      id: item.citeKey || item.id,
      type: mapZotTypeToCSL(item.itemType),
      title: item.title,
    };
    if (authors.length > 0) record.author = authors;
    if (editors.length > 0) record.editor = editors;
    if (item.year) record.issued = { 'date-parts': [[item.year]] };
    if (item.itemType === 'book') {
      if (item.venue || item.publisher) record.publisher = item.publisher || item.venue;
    } else {
      if (item.venue) record['container-title'] = item.venue;
      if (item.publisher) record.publisher = item.publisher;
    }
    if (item.volume) record.volume = item.volume;
    if (item.issue) record.issue = item.issue;
    if (item.pages) record.page = item.pages;
    if (item.doi) record.DOI = item.doi;
    if (item.url) record.URL = item.url;
    if (item.isbn) record.ISBN = item.isbn;
    if (item.abstractNote) record.abstract = item.abstractNote;
    if (item.tags.length > 0) record.keyword = item.tags.join(', ');
    if (item.arxivId) record.note = `arXiv:${item.arxivId}`;
    return record as unknown as CSLJsonItem;
  });

  return JSON.stringify(records, null, 2);
}

export function parseCSLJson(
  input: string,
  options: ParseImportOptions = {},
): readonly ZotReference[] {
  const parsed: unknown = JSON.parse(input);
  const rawList: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items)
      ? (parsed as { items: unknown[] }).items
      : parsed && typeof parsed === 'object'
        ? [parsed]
        : [];

  const nowIso = (options.now ?? new Date()).toISOString();
  const collectionIds = [...(options.collectionIds ?? [])];
  const items: ZotReference[] = [];

  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) continue;

    const toCreators = (raw: unknown, role: 'author' | 'editor'): ZotCreator[] => {
      if (!Array.isArray(raw)) return [];
      return raw
        .map((c): ZotCreator | null => {
          if (!c || typeof c !== 'object') return null;
          const co = c as CSLName;
          if (typeof co.family === 'string' && co.family.trim()) {
            return {
              firstName: typeof co.given === 'string' ? co.given.trim() : '',
              lastName: co.family.trim(),
              role,
            };
          }
          if (typeof co.literal === 'string' && co.literal.trim()) {
            return parseSingleCreatorName(co.literal, role);
          }
          return null;
        })
        .filter((c): c is ZotCreator => Boolean(c));
    };

    const creators = [
      ...toCreators(obj.author, 'author'),
      ...toCreators(obj.editor, 'editor'),
    ];

    let year: number | null = null;
    const issued = obj.issued as { 'date-parts'?: unknown; raw?: unknown } | undefined;
    if (issued && Array.isArray(issued['date-parts']) && Array.isArray(issued['date-parts'][0])) {
      const firstPart = Number(issued['date-parts'][0][0]);
      if (Number.isFinite(firstPart) && firstPart >= 1400 && firstPart <= 2200) {
        year = firstPart;
      }
    } else if (typeof obj.year === 'number' && Number.isFinite(obj.year)) {
      year = Math.floor(obj.year);
    }

    const noteStr = typeof obj.note === 'string' ? obj.note : '';
    const arxivMatch = noteStr.match(/arxiv:\s*([0-9]{4}\.[0-9]{4,5}(?:v\d+)?)/i);
    const itemType = mapCSLTypeToZot(typeof obj.type === 'string' ? obj.type : 'article-journal', noteStr);

    const containerTitle =
      typeof obj['container-title'] === 'string' ? obj['container-title'].trim() : '';
    const publisher = typeof obj.publisher === 'string' ? obj.publisher.trim() : '';
    const venue = containerTitle || publisher;

    const rawKeyword = typeof obj.keyword === 'string' ? obj.keyword : '';
    const tags = Array.from(
      new Set(
        rawKeyword
          .split(/[;,]/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    );

    const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
    const citeKey = rawId && /^[a-zA-Z0-9_:-]+$/.test(rawId)
      ? rawId
      : generateCiteKey(creators, year, title);

    items.push({
      id: createZotId('ref'),
      citeKey,
      itemType,
      title,
      creators,
      year,
      venue,
      ...(publisher && publisher !== venue ? { publisher } : {}),
      ...(typeof obj.volume === 'string' && obj.volume.trim() ? { volume: obj.volume.trim() } : {}),
      ...(typeof obj.issue === 'string' && obj.issue.trim() ? { issue: obj.issue.trim() } : {}),
      ...(typeof obj.page === 'string' && obj.page.trim() ? { pages: obj.page.trim() } : {}),
      ...(typeof obj.DOI === 'string' && obj.DOI.trim()
        ? { doi: obj.DOI.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '') }
        : {}),
      ...(arxivMatch ? { arxivId: arxivMatch[1] } : {}),
      ...(typeof obj.URL === 'string' && obj.URL.trim() ? { url: obj.URL.trim() } : {}),
      ...(typeof obj.ISBN === 'string' && obj.ISBN.trim() ? { isbn: obj.ISBN.trim() } : {}),
      abstractNote: typeof obj.abstract === 'string' ? obj.abstract.trim() : '',
      collectionIds,
      tags,
      notes: [],
      annotations: [],
      dateAdded: nowIso,
      dateModified: nowIso,
    });
  }

  return items;
}

function mapRISTypeToZot(ty: string): ZotItemType {
  switch (ty.toUpperCase()) {
    case 'JOUR':
    case 'EJOUR':
      return 'journalArticle';
    case 'CONF':
    case 'CPAPER':
      return 'conferencePaper';
    case 'BOOK':
    case 'CHAP':
    case 'EBOOK':
      return 'book';
    case 'THES':
      return 'thesis';
    case 'ELEC':
    case 'ICOMM':
      return 'webpage';
    case 'UNPB':
    case 'RPRT':
    case 'GEN':
    default:
      return 'preprint';
  }
}

function mapZotTypeToRIS(itemType: ZotItemType): string {
  switch (itemType) {
    case 'journalArticle':
      return 'JOUR';
    case 'conferencePaper':
      return 'CONF';
    case 'book':
      return 'BOOK';
    case 'thesis':
      return 'THES';
    case 'webpage':
      return 'ELEC';
    case 'preprint':
    default:
      return 'UNPB';
  }
}

export function parseRIS(
  input: string,
  options: ParseImportOptions = {},
): readonly ZotReference[] {
  const nowIso = (options.now ?? new Date()).toISOString();
  const collectionIds = [...(options.collectionIds ?? [])];
  const lines = input.split(/\r?\n/);
  const records: Record<string, string[]>[] = [];
  let current: Record<string, string[]> | null = null;

  for (const line of lines) {
    const match = line.match(/^([A-Z0-9]{2})\s{1,2}-\s?(.*)$/);
    if (!match) continue;
    const tag = match[1]!;
    const val = match[2]!.trim();
    if (tag === 'TY') {
      current = { TY: [val] };
      continue;
    }
    if (!current) continue;
    if (tag === 'ER') {
      records.push(current);
      current = null;
      continue;
    }
    if (!current[tag]) current[tag] = [];
    current[tag]!.push(val);
  }
  if (current) records.push(current);

  const items: ZotReference[] = [];
  for (const rec of records) {
    const title = (rec.TI?.[0] ?? rec.T1?.[0] ?? '').trim();
    if (!title) continue;
    const ty = rec.TY?.[0] ?? 'JOUR';
    const authors = [...(rec.AU ?? []), ...(rec.A1 ?? [])]
      .map((n) => parseSingleCreatorName(n, 'author'))
      .filter((c): c is ZotCreator => Boolean(c));
    const editors = [...(rec.ED ?? []), ...(rec.A2 ?? [])]
      .map((n) => parseSingleCreatorName(n, 'editor'))
      .filter((c): c is ZotCreator => Boolean(c));
    const creators = [...authors, ...editors];

    const yearRaw = rec.PY?.[0] ?? rec.Y1?.[0] ?? '';
    const yearMatch = yearRaw.match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
    const year = yearMatch ? Number.parseInt(yearMatch[1]!, 10) : null;

    const venue = (rec.JO?.[0] ?? rec.JF?.[0] ?? rec.T2?.[0] ?? rec.PB?.[0] ?? '').trim();
    const publisher = rec.PB?.[0]?.trim();
    const sp = rec.SP?.[0]?.trim();
    const ep = rec.EP?.[0]?.trim();
    const pages = sp && ep ? `${sp}–${ep}` : sp || undefined;
    const doi = rec.DO?.[0]?.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
    const url = rec.UR?.[0]?.trim();
    const abstractNote = (rec.AB ?? rec.N2 ?? []).join(' ').trim();
    const tags = Array.from(new Set((rec.KW ?? []).map((t) => t.trim()).filter(Boolean)));
    const citeKey = rec.ID?.[0]?.trim() || generateCiteKey(creators, year, title);

    items.push({
      id: createZotId('ref'),
      citeKey,
      itemType: mapRISTypeToZot(ty),
      title,
      creators,
      year,
      venue,
      ...(publisher && publisher !== venue ? { publisher } : {}),
      ...(rec.VL?.[0] ? { volume: rec.VL[0].trim() } : {}),
      ...(rec.IS?.[0] ? { issue: rec.IS[0].trim() } : {}),
      ...(pages ? { pages } : {}),
      ...(doi ? { doi } : {}),
      ...(url ? { url } : {}),
      ...(rec.SN?.[0] ? { isbn: rec.SN[0].trim() } : {}),
      abstractNote,
      collectionIds,
      tags,
      notes: [],
      annotations: [],
      dateAdded: nowIso,
      dateModified: nowIso,
    });
  }

  return items;
}

export function serializeRIS(items: readonly ZotReference[]): string {
  return items
    .map((item) => {
      const lines: string[] = [];
      lines.push(`TY  - ${mapZotTypeToRIS(item.itemType)}`);
      lines.push(`ID  - ${item.citeKey}`);
      lines.push(`TI  - ${item.title}`);
      for (const c of item.creators) {
        const tag = c.role === 'editor' ? 'ED' : 'AU';
        lines.push(`${tag}  - ${c.firstName ? `${c.lastName}, ${c.firstName}` : c.lastName}`);
      }
      if (item.year) lines.push(`PY  - ${item.year}`);
      if (item.venue) {
        lines.push(`${item.itemType === 'journalArticle' ? 'JO' : 'T2'}  - ${item.venue}`);
      }
      if (item.publisher) lines.push(`PB  - ${item.publisher}`);
      if (item.volume) lines.push(`VL  - ${item.volume}`);
      if (item.issue) lines.push(`IS  - ${item.issue}`);
      if (item.pages) {
        const [sp, ep] = item.pages.split(/[-–—]+/);
        if (sp) lines.push(`SP  - ${sp.trim()}`);
        if (ep) lines.push(`EP  - ${ep.trim()}`);
      }
      if (item.doi) lines.push(`DO  - ${item.doi}`);
      if (item.url) lines.push(`UR  - ${item.url}`);
      if (item.isbn) lines.push(`SN  - ${item.isbn}`);
      if (item.abstractNote) lines.push(`AB  - ${item.abstractNote.replace(/\r?\n/g, ' ')}`);
      for (const tag of item.tags) lines.push(`KW  - ${tag}`);
      lines.push('ER  - ');
      return lines.join('\n');
    })
    .join('\n\n');
}

/**
 * Automatically detects BibTeX, CSL-JSON, or RIS format and parses references.
 */
export function importReferencesAuto(
  raw: string,
  options: ParseImportOptions = {},
): ImportResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { format: 'bibtex', items: [], warnings: ['Import input is empty.'] };
  }

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const items = parseCSLJson(trimmed, options);
      return {
        format: 'csl-json',
        items,
        warnings: items.length === 0 ? ['No valid CSL-JSON reference objects with a title were found.'] : [],
      };
    } catch {
      return {
        format: 'csl-json',
        items: [],
        warnings: ['Invalid JSON syntax in CSL-JSON payload.'],
      };
    }
  }

  if (/^TY\s{1,2}-\s/m.test(trimmed)) {
    const items = parseRIS(trimmed, options);
    return {
      format: 'ris',
      items,
      warnings: items.length === 0 ? ['No valid RIS records with a title (TI/T1) were found.'] : [],
    };
  }

  if (/@[a-zA-Z]+\s*[{(]/.test(trimmed)) {
    const items = parseBibTeX(trimmed, options);
    return {
      format: 'bibtex',
      items,
      warnings: items.length === 0 ? ['No valid BibTeX entries with a title were found.'] : [],
    };
  }

  return {
    format: 'bibtex',
    items: [],
    warnings: ['Unrecognized format. Paste BibTeX (@article{...}), CSL-JSON ([...]), or RIS (TY  - ...).'],
  };
}
