import { describe, expect, it } from 'vitest';
import {
  decodeLatexText,
  formatItemBibTeX,
  importReferencesAuto,
  parseBibTeX,
  parseCSLJson,
  parseRIS,
  serializeBibTeX,
  serializeCSLJson,
  serializeRIS,
} from '@/core/bibtex';
import {
  collectTagSummaries,
  countCollectionItems,
  filterAndSortReferences,
  formatAPA,
  formatBibliography,
  formatChicago,
  formatCitation,
  formatIEEE,
  formatInTextCitation,
  formatMLA,
  getCollectionDescendantIds,
} from '@/core/citations';
import { createSeedLibrary } from '@/core/seed';

describe('Zotero Citation Formatters (APA 7th, IEEE, Chicago, MLA 9th, BibTeX)', () => {
  const seed = createSeedLibrary();
  const lamport = seed.items.find((i) => i.citeKey === 'lamport1978time')!;
  const ongaro = seed.items.find((i) => i.citeKey === 'ongaro2014search')!;
  const vaswani = seed.items.find((i) => i.citeKey === 'vaswani2017attention')!;
  const kleppmannBook = seed.items.find((i) => i.citeKey === 'kleppmann2017designing')!;

  it('formats authentic APA 7th citations across article, conference, multi-author, and book items', () => {
    const apaLamport = formatAPA(lamport);
    expect(apaLamport).toContain('Lamport, L.');
    expect(apaLamport).toContain('(1978).');
    expect(apaLamport).toContain('Communications of the ACM, 21(7), 558–565.');
    expect(apaLamport).toContain('https://doi.org/10.1145/359545.359563');

    const apaOngaro = formatAPA(ongaro);
    expect(apaOngaro).toContain('Ongaro, D., & Ousterhout, J.');
    expect(apaOngaro).toContain('(2014).');
    expect(apaOngaro).toContain('In 2014 USENIX Annual Technical Conference');

    const apaBook = formatAPA(kleppmannBook);
    expect(apaBook).toContain('Kleppmann, M. (2017).');
    expect(apaBook).toContain("O'Reilly Media.");
  });

  it('formats authentic IEEE citations with numbered prefix and et al. for 7+ authors', () => {
    const ieeeLamport = formatIEEE(lamport, 1);
    expect(ieeeLamport.startsWith('[1] L. Lamport,')).toBe(true);
    expect(ieeeLamport).toContain('"Time, Clocks, and the Ordering of Events in a Distributed System,"');
    expect(ieeeLamport).toContain('vol. 21, no. 7, pp. 558–565, 1978.');
    expect(ieeeLamport).toContain('doi: 10.1145/359545.359563.');

    const ieeeVaswani = formatIEEE(vaswani, 2);
    expect(ieeeVaswani).toContain('[2] A. Vaswani et al.,');
    expect(ieeeVaswani).toContain('arXiv:1706.03762');
  });

  it('formats authentic Chicago (Author-Date) and MLA 9th citations', () => {
    const chicagoLamport = formatChicago(lamport);
    expect(chicagoLamport).toContain('Lamport, Leslie. 1978.');
    expect(chicagoLamport).toContain('"Time, Clocks, and the Ordering of Events in a Distributed System."');
    expect(chicagoLamport).toContain('Communications of the ACM 21 (7): 558–565.');

    const mlaVaswani = formatMLA(vaswani);
    expect(mlaVaswani).toContain('Vaswani, Ashish, et al.');
    expect(mlaVaswani).toContain('"Attention Is All You Need."');
    expect(mlaVaswani).toContain('vol. 30, 2017, pp. 5998–6008.');

    const bib = formatCitation(lamport, 'bibtex');
    expect(bib).toContain('@article{lamport1978time,');
    expect(bib).toContain('doi = {10.1145/359545.359563}');
  });

  it('formats inline Author-Year citations and multi-item bibliographies', () => {
    expect(formatInTextCitation(lamport)).toBe('(Lamport, 1978)');
    expect(formatInTextCitation(ongaro)).toBe('(Ongaro & Ousterhout, 2014)');
    expect(formatInTextCitation(vaswani)).toBe('(Vaswani et al., 2017)');

    const multiIeee = formatBibliography([lamport, ongaro], 'ieee');
    expect(multiIeee).toContain('[1] L. Lamport');
    expect(multiIeee).toContain('[2] D. Ongaro and J. Ousterhout');
  });
});

describe('Zotero BibTeX, CSL-JSON, and RIS Roundtrip Parsers & Serializers', () => {
  const seed = createSeedLibrary();

  it('parses complex BibTeX with nested braces, @string macros, LaTeX diacritics, and noble name particles', () => {
    const rawBib = `
@string{cacm = "Communications of the ACM"}
@comment{ignored comment block}

@article{rockstrom2009test,
  title = {A {Safe Operating Space} for {Humanity}: {CO2} \& Climate},
  author = {Rockstr\\"{o}m, Johan and Peter van Hardenberg and Marc Pregui\\c{c}a},
  year = 2009,
  journal = cacm,
  volume = {461},
  number = {7263},
  pages = {472--475},
  doi = {https://doi.org/10.1038/461472a},
  keywords = {climate, earth-systems; foundational},
  abstract = {Examines planetary boundaries and non-linear tipping points.}
}

@misc{vaswani2017preprint,
  title = {Attention Is All You Need},
  author = {Ashish Vaswani and Noam Shazeer},
  year = {2017},
  eprint = {1706.03762},
  archivePrefix = {arXiv}
}
`;
    const parsed = parseBibTeX(rawBib, { collectionIds: ['col-climate'] });
    expect(parsed).toHaveLength(2);

    const first = parsed[0]!;
    expect(first.citeKey).toBe('rockstrom2009test');
    expect(first.itemType).toBe('journalArticle');
    expect(first.title).toBe('A Safe Operating Space for Humanity: CO2 & Climate');
    expect(first.creators[0]).toEqual({ firstName: 'Johan', lastName: 'Rockström', role: 'author' });
    expect(first.creators[1]).toEqual({
      firstName: 'Peter',
      lastName: 'van Hardenberg',
      role: 'author',
    });
    expect(first.creators[2]?.lastName).toBe('Preguiça');
    expect(first.venue).toBe('Communications of the ACM');
    expect(first.doi).toBe('10.1038/461472a');
    expect(first.tags).toEqual(['climate', 'earth-systems', 'foundational']);
    expect(first.collectionIds).toEqual(['col-climate']);

    const second = parsed[1]!;
    expect(second.itemType).toBe('preprint');
    expect(second.arxivId).toBe('1706.03762');

    expect(decodeLatexText("Caf\\'e \\& {Na\\\"ive}--Systems")).toBe('Café & Naïve–Systems');
  });

  it('roundtrips all 12 seeded papers cleanly through BibTeX, CSL-JSON, and RIS', () => {
    const bibExport = serializeBibTeX(seed.items);
    const bibReimported = parseBibTeX(bibExport);
    expect(bibReimported).toHaveLength(12);
    expect(bibReimported[0]?.title).toBe(seed.items[0]?.title);
    expect(bibReimported[0]?.doi).toBe(seed.items[0]?.doi);
    expect(formatItemBibTeX(seed.items[4]!)).toContain('eprint = {1706.03762}');

    const cslExport = serializeCSLJson(seed.items);
    const cslReimported = parseCSLJson(cslExport);
    expect(cslReimported).toHaveLength(12);
    expect(cslReimported[0]?.citeKey).toBe('lamport1978time');
    expect(cslReimported[0]?.year).toBe(1978);
    expect(cslReimported[0]?.creators[0]?.lastName).toBe('Lamport');
    expect(cslReimported[4]?.arxivId).toBe('1706.03762');

    const risExport = serializeRIS(seed.items.slice(0, 3));
    const risReimported = parseRIS(risExport);
    expect(risReimported).toHaveLength(3);
    expect(risReimported[0]?.title).toBe(seed.items[0]?.title);
    expect(risReimported[0]?.doi).toBe('10.1145/359545.359563');

    // Auto-detection across all three formats
    expect(importReferencesAuto(bibExport).format).toBe('bibtex');
    expect(importReferencesAuto(cslExport).format).toBe('csl-json');
    expect(importReferencesAuto(risExport).format).toBe('ris');
  });
});

describe('Zotero Nested Collection, Tag, Search & Sort Queries', () => {
  const seed = createSeedLibrary();

  it('includes nested child collection items when filtering by parent collection', () => {
    const distDescendants = getCollectionDescendantIds(seed.collections, 'col-dist');
    expect(distDescendants.has('col-dist')).toBe(true);
    expect(distDescendants.has('col-dist-consensus')).toBe(true);

    const counts = countCollectionItems(seed.items, seed.collections);
    expect(counts.all).toBe(12);
    expect(counts['col-dist']).toBe(6);
    expect(counts['col-dist-consensus']).toBe(3);
    expect(counts['col-cog']).toBe(4);
    expect(counts['col-climate']).toBe(2);
    expect(counts['col-mypubs']).toBe(2);

    const distItems = filterAndSortReferences(seed.items, seed.collections, {
      collectionScope: 'col-dist',
      selectedTags: [],
      searchQuery: '',
      sortField: 'year',
      sortDirection: 'asc',
    });
    expect(distItems).toHaveLength(6);
    expect(distItems[0]?.citeKey).toBe('lamport1978time');
  });

  it('filters by multiple color-coded tags and searches across notes and highlight annotations', () => {
    const tagSummaries = collectTagSummaries(seed.items, seed.tagColors);
    expect(tagSummaries.find((t) => t.name === 'foundational')?.color).toBe('#cc2936');

    const multiTag = filterAndSortReferences(seed.items, seed.collections, {
      collectionScope: 'all',
      selectedTags: ['consensus', 'cited-in-draft'],
      searchQuery: '',
      sortField: 'title',
      sortDirection: 'asc',
    });
    expect(multiTag.map((i) => i.citeKey)).toEqual(['ongaro2014search', 'lamport1978time']);

    // Search text present ONLY inside highlight annotation margin comments ("HotStuff")
    const annotationHit = filterAndSortReferences(seed.items, seed.collections, {
      collectionScope: 'all',
      selectedTags: [],
      searchQuery: 'HotStuff',
      sortField: 'year',
      sortDirection: 'desc',
    });
    expect(annotationHit).toHaveLength(1);
    expect(annotationHit[0]?.citeKey).toBe('castro1999practical');
  });
});
