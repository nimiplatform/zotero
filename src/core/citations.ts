import { formatItemBibTeX } from './bibtex';
import type {
  ZotCitationStyle,
  ZotCollection,
  ZotCreator,
  ZotFilterQuery,
  ZotReference,
} from './types';
import { ZOT_TAG_PALETTE } from './types';

function toInitials(firstName: string, spaced = true): string {
  const parts = firstName
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (parts.length === 0) return '';
  return parts
    .map((p) => {
      const clean = p.replace(/\.$/, '');
      return clean ? `${clean[0]!.toUpperCase()}.` : '';
    })
    .filter(Boolean)
    .join(spaced ? ' ' : '');
}

/**
 * Formats compact creator display for the Zotero middle table column.
 */
export function formatCreatorColumn(creators: readonly ZotCreator[]): string {
  if (creators.length === 0) return '—';
  const first = creators[0]!;
  if (creators.length === 1) {
    return first.firstName ? `${first.lastName}, ${toInitials(first.firstName)}` : first.lastName;
  }
  if (creators.length === 2) {
    return `${first.lastName} & ${creators[1]!.lastName}`;
  }
  return `${first.lastName} et al.`;
}

/**
 * Formats an inline Author-Year citation, e.g. `(Lamport, 1978)` or `(Vaswani et al., 2017)`.
 */
export function formatInTextCitation(item: ZotReference): string {
  const yr = item.year ? String(item.year) : 'n.d.';
  if (item.creators.length === 0) return `(${item.title.slice(0, 24)}, ${yr})`;
  if (item.creators.length === 1) return `(${item.creators[0]!.lastName}, ${yr})`;
  if (item.creators.length === 2) {
    return `(${item.creators[0]!.lastName} & ${item.creators[1]!.lastName}, ${yr})`;
  }
  return `(${item.creators[0]!.lastName} et al., ${yr})`;
}

function ensurePeriod(text: string): string {
  const t = text.trim();
  if (!t) return '';
  return /[.!?]$/.test(t) ? t : `${t}.`;
}

function formatLocatorUrl(item: ZotReference): string {
  if (item.doi) return `https://doi.org/${item.doi}`;
  if (item.arxivId) return `https://arxiv.org/abs/${item.arxivId}`;
  return item.url ?? '';
}

/**
 * APA 7th Edition citation formatter.
 */
export function formatAPA(item: ZotReference): string {
  const authors = item.creators.map((c) => {
    const initials = toInitials(c.firstName, true);
    return initials ? `${c.lastName}, ${initials}` : c.lastName;
  });

  let authorSegment = '';
  if (authors.length === 1) {
    authorSegment = authors[0]!;
  } else if (authors.length === 2) {
    authorSegment = `${authors[0]}, & ${authors[1]}`;
  } else if (authors.length > 2 && authors.length <= 20) {
    authorSegment = `${authors.slice(0, -1).join(', ')}, & ${authors[authors.length - 1]}`;
  } else if (authors.length > 20) {
    authorSegment = `${authors.slice(0, 19).join(', ')}, ... ${authors[authors.length - 1]}`;
  }

  const yearSegment = `(${item.year ?? 'n.d.'}).`;
  const titleSegment = ensurePeriod(item.title);
  const parts: string[] = [];
  if (authorSegment) parts.push(ensurePeriod(authorSegment));
  parts.push(yearSegment);
  parts.push(titleSegment);

  if (item.itemType === 'journalArticle') {
    const venueBits: string[] = [];
    if (item.venue) venueBits.push(item.venue);
    if (item.volume) {
      venueBits.push(item.issue ? `${item.volume}(${item.issue})` : item.volume);
    }
    if (item.pages) venueBits.push(item.pages);
    if (venueBits.length > 0) parts.push(`${venueBits.join(', ')}.`);
  } else if (item.itemType === 'conferencePaper') {
    const venueStr = item.venue ? `In ${item.venue}` : '';
    const pagesStr = item.pages ? ` (pp. ${item.pages})` : '';
    const pubStr = item.publisher ? `. ${item.publisher}` : '';
    if (venueStr || pagesStr) parts.push(`${venueStr}${pagesStr}${pubStr}.`);
  } else if (item.itemType === 'book') {
    const pub = item.publisher || item.venue;
    if (pub) parts.push(ensurePeriod(pub));
  } else if (item.itemType === 'preprint') {
    const label = item.arxivId ? `arXiv preprint arXiv:${item.arxivId}` : item.venue;
    if (label) parts.push(ensurePeriod(label));
  } else if (item.itemType === 'thesis') {
    parts.push(`[Doctoral dissertation${item.venue ? `, ${item.venue}` : ''}].`);
  } else if (item.venue) {
    parts.push(ensurePeriod(item.venue));
  }

  const locator = formatLocatorUrl(item);
  if (locator) parts.push(locator);

  return parts.join(' ').replace(/\.\./g, '.').trim();
}

/**
 * IEEE citation formatter (numbered when `index` is provided).
 */
export function formatIEEE(item: ZotReference, index?: number): string {
  const prefix = typeof index === 'number' ? `[${index}] ` : '';
  const formatted = item.creators.map((c) => {
    const initials = toInitials(c.firstName, true);
    return initials ? `${initials} ${c.lastName}` : c.lastName;
  });

  let authorStr = '';
  if (formatted.length === 1) {
    authorStr = formatted[0]!;
  } else if (formatted.length === 2) {
    authorStr = `${formatted[0]} and ${formatted[1]}`;
  } else if (formatted.length > 2 && formatted.length <= 6) {
    authorStr = `${formatted.slice(0, -1).join(', ')}, and ${formatted[formatted.length - 1]}`;
  } else if (formatted.length > 6) {
    authorStr = `${formatted[0]} et al.`;
  }

  const chunks: string[] = [];
  if (authorStr) chunks.push(`${authorStr},`);

  if (item.itemType === 'book') {
    chunks.push(`${item.title}.`);
    const pub = item.publisher || item.venue;
    if (pub) chunks.push(`${pub},`);
    if (item.year) chunks.push(`${item.year}.`);
  } else {
    chunks.push(`"${item.title},"`);
    if (item.itemType === 'conferencePaper' && item.venue) {
      chunks.push(`in ${item.venue},`);
    } else if (item.venue) {
      chunks.push(`${item.venue},`);
    } else if (item.arxivId) {
      chunks.push(`arXiv:${item.arxivId},`);
    }
    if (item.volume) chunks.push(`vol. ${item.volume},`);
    if (item.issue) chunks.push(`no. ${item.issue},`);
    if (item.pages) chunks.push(`pp. ${item.pages},`);
    if (item.year) chunks.push(`${item.year}.`);
  }

  if (item.doi) {
    chunks.push(`doi: ${item.doi}.`);
  } else if (item.arxivId && !chunks.some((c) => c.includes(item.arxivId!))) {
    chunks.push(`arXiv:${item.arxivId}.`);
  } else if (item.url && !item.doi) {
    chunks.push(`[Online]. Available: ${item.url}`);
  }

  return `${prefix}${chunks.join(' ').replace(/,\s*\./g, '.')}`.trim();
}

/**
 * Chicago Manual of Style (Author-Date) citation formatter.
 */
export function formatChicago(item: ZotReference): string {
  const creators = item.creators;
  let authorStr = '';
  if (creators.length === 1) {
    const c = creators[0]!;
    authorStr = c.firstName ? `${c.lastName}, ${c.firstName}` : c.lastName;
  } else if (creators.length === 2) {
    const c0 = creators[0]!;
    const c1 = creators[1]!;
    const first = c0.firstName ? `${c0.lastName}, ${c0.firstName}` : c0.lastName;
    const second = c1.firstName ? `${c1.firstName} ${c1.lastName}` : c1.lastName;
    authorStr = `${first}, and ${second}`;
  } else if (creators.length >= 3) {
    const c0 = creators[0]!;
    const first = c0.firstName ? `${c0.lastName}, ${c0.firstName}` : c0.lastName;
    const middle = creators
      .slice(1, -1)
      .map((c) => (c.firstName ? `${c.firstName} ${c.lastName}` : c.lastName));
    const last = creators[creators.length - 1]!;
    const lastStr = last.firstName ? `${last.firstName} ${last.lastName}` : last.lastName;
    authorStr = `${[first, ...middle].join(', ')}, and ${lastStr}`;
  }

  const parts: string[] = [];
  if (authorStr) parts.push(ensurePeriod(authorStr));
  parts.push(`${item.year ?? 'n.d.'}.`);

  if (item.itemType === 'book') {
    parts.push(ensurePeriod(item.title));
    const pub = item.publisher || item.venue;
    if (pub) parts.push(ensurePeriod(pub));
  } else {
    parts.push(`"${item.title}."`);
    if (item.itemType === 'journalArticle' && item.venue) {
      let details = item.venue;
      if (item.volume) {
        details += ` ${item.volume}`;
        if (item.issue) details += ` (${item.issue})`;
      }
      if (item.pages) details += `: ${item.pages}`;
      parts.push(ensurePeriod(details));
    } else if (item.itemType === 'conferencePaper' && item.venue) {
      const details = item.pages ? `In ${item.venue}, ${item.pages}` : `In ${item.venue}`;
      parts.push(ensurePeriod(details));
    } else if (item.venue) {
      parts.push(ensurePeriod(item.venue));
    }
  }

  const locator = formatLocatorUrl(item);
  if (locator) parts.push(ensurePeriod(locator));
  return parts.join(' ').replace(/\.\./g, '.').trim();
}

/**
 * MLA 9th Edition citation formatter.
 */
export function formatMLA(item: ZotReference): string {
  const creators = item.creators;
  let authorStr = '';
  if (creators.length === 1) {
    const c = creators[0]!;
    authorStr = c.firstName ? `${c.lastName}, ${c.firstName}` : c.lastName;
  } else if (creators.length === 2) {
    const c0 = creators[0]!;
    const c1 = creators[1]!;
    const first = c0.firstName ? `${c0.lastName}, ${c0.firstName}` : c0.lastName;
    const second = c1.firstName ? `${c1.firstName} ${c1.lastName}` : c1.lastName;
    authorStr = `${first}, and ${second}`;
  } else if (creators.length >= 3) {
    const c0 = creators[0]!;
    const first = c0.firstName ? `${c0.lastName}, ${c0.firstName}` : c0.lastName;
    authorStr = `${first}, et al`;
  }

  const parts: string[] = [];
  if (authorStr) parts.push(ensurePeriod(authorStr));

  if (item.itemType === 'book') {
    parts.push(ensurePeriod(item.title));
    const tail: string[] = [];
    const pub = item.publisher || item.venue;
    if (pub) tail.push(pub);
    if (item.year) tail.push(String(item.year));
    if (tail.length > 0) parts.push(ensurePeriod(tail.join(', ')));
  } else {
    parts.push(`"${item.title}."`);
    const container: string[] = [];
    if (item.venue) container.push(item.venue);
    if (item.volume) container.push(`vol. ${item.volume}`);
    if (item.issue) container.push(`no. ${item.issue}`);
    if (item.year) container.push(String(item.year));
    if (item.pages) container.push(`pp. ${item.pages}`);
    if (container.length > 0) parts.push(ensurePeriod(container.join(', ')));
  }

  const locator = formatLocatorUrl(item);
  if (locator) parts.push(ensurePeriod(locator));

  return parts.join(' ').replace(/\.\./g, '.').trim();
}

export function formatCitation(
  item: ZotReference,
  style: ZotCitationStyle,
  index?: number,
): string {
  switch (style) {
    case 'apa':
      return formatAPA(item);
    case 'ieee':
      return formatIEEE(item, index);
    case 'chicago':
      return formatChicago(item);
    case 'mla':
      return formatMLA(item);
    case 'bibtex':
      return formatItemBibTeX(item);
  }
}

export function formatBibliography(
  items: readonly ZotReference[],
  style: ZotCitationStyle,
): string {
  if (items.length === 0) return '';
  if (style === 'bibtex') {
    return items.map((item) => formatItemBibTeX(item)).join('\n\n');
  }
  return items
    .map((item, idx) => formatCitation(item, style, idx + 1))
    .join('\n\n');
}

/**
 * Returns the target collection ID plus all nested descendant collection IDs.
 */
export function getCollectionDescendantIds(
  collections: readonly ZotCollection[],
  collectionId: string,
): Set<string> {
  const result = new Set<string>([collectionId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const col of collections) {
      if (col.parentId && result.has(col.parentId) && !result.has(col.id)) {
        result.add(col.id);
        expanded = true;
      }
    }
  }
  return result;
}

export function countCollectionItems(
  items: readonly ZotReference[],
  collections: readonly ZotCollection[],
): Record<string, number> {
  const counts: Record<string, number> = {
    all: items.length,
    unfiled: items.filter((item) => item.collectionIds.length === 0).length,
    starred: items.filter((item) => Boolean(item.starred)).length,
  };
  for (const col of collections) {
    const scopeIds = getCollectionDescendantIds(collections, col.id);
    counts[col.id] = items.filter((item) =>
      item.collectionIds.some((cid) => scopeIds.has(cid)),
    ).length;
  }
  return counts;
}

export interface ZotTagSummary {
  readonly name: string;
  readonly count: number;
  readonly color: string;
}

export function collectTagSummaries(
  items: readonly ZotReference[],
  tagColors: Readonly<Record<string, string>>,
): readonly ZotTagSummary[] {
  const map = new Map<string, number>();
  for (const item of items) {
    for (const tag of item.tags) {
      const normalized = tag.trim();
      if (!normalized) continue;
      map.set(normalized, (map.get(normalized) ?? 0) + 1);
    }
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count], idx) => ({
      name,
      count,
      color: tagColors[name] ?? ZOT_TAG_PALETTE[idx % ZOT_TAG_PALETTE.length]!,
    }));
}

export function filterAndSortReferences(
  items: readonly ZotReference[],
  collections: readonly ZotCollection[],
  query: ZotFilterQuery,
): readonly ZotReference[] {
  const scopeSet =
    query.collectionScope !== 'all' &&
    query.collectionScope !== 'unfiled' &&
    query.collectionScope !== 'starred'
      ? getCollectionDescendantIds(collections, query.collectionScope)
      : null;

  const searchTerms = query.searchQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const selectedTagsLower = query.selectedTags.map((t) => t.toLowerCase());

  const filtered = items.filter((item) => {
    if (query.collectionScope === 'unfiled' && item.collectionIds.length > 0) {
      return false;
    }
    if (query.collectionScope === 'starred' && !item.starred) {
      return false;
    }
    if (scopeSet && !item.collectionIds.some((cid) => scopeSet.has(cid))) {
      return false;
    }
    if (query.itemType && query.itemType !== 'all' && item.itemType !== query.itemType) {
      return false;
    }
    if (selectedTagsLower.length > 0) {
      const itemTags = new Set(item.tags.map((t) => t.toLowerCase()));
      if (!selectedTagsLower.every((tag) => itemTags.has(tag))) {
        return false;
      }
    }
    if (searchTerms.length > 0) {
      const haystack = [
        item.title,
        item.citeKey,
        item.venue,
        item.publisher ?? '',
        item.year ? String(item.year) : '',
        item.doi ?? '',
        item.arxivId ?? '',
        item.abstractNote,
        ...item.creators.map((c) => `${c.firstName} ${c.lastName}`),
        ...item.tags,
        ...item.notes.map((n) => `${n.title} ${n.content}`),
        ...item.annotations.map((a) => `${a.quote} ${a.comment}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!searchTerms.every((term) => haystack.includes(term))) {
        return false;
      }
    }
    return true;
  });

  const dir = query.sortDirection === 'asc' ? 1 : -1;

  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (query.sortField) {
      case 'title':
        cmp = a.title.localeCompare(b.title);
        break;
      case 'creator':
        cmp = (a.creators[0]?.lastName ?? '').localeCompare(b.creators[0]?.lastName ?? '');
        break;
      case 'year':
        cmp = (a.year ?? 0) - (b.year ?? 0);
        break;
      case 'itemType':
        cmp = a.itemType.localeCompare(b.itemType);
        break;
      case 'venue':
        cmp = a.venue.localeCompare(b.venue);
        break;
      case 'dateAdded':
      default:
        cmp = Date.parse(a.dateAdded) - Date.parse(b.dateAdded);
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return a.title.localeCompare(b.title);
  });
}
