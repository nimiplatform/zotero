export type ZotItemType =
  | 'journalArticle'
  | 'conferencePaper'
  | 'book'
  | 'preprint'
  | 'thesis'
  | 'webpage';

export const ZOT_ITEM_TYPES: readonly ZotItemType[] = [
  'journalArticle',
  'conferencePaper',
  'book',
  'preprint',
  'thesis',
  'webpage',
];

export const ZOT_ITEM_TYPE_LABELS: Record<ZotItemType, string> = {
  journalArticle: 'Journal Article',
  conferencePaper: 'Conference Paper',
  book: 'Book',
  preprint: 'Preprint',
  thesis: 'Thesis',
  webpage: 'Web Page',
};

export type ZotCitationStyle = 'apa' | 'ieee' | 'chicago' | 'mla' | 'bibtex';

export const ZOT_CITATION_STYLES: readonly ZotCitationStyle[] = [
  'apa',
  'ieee',
  'chicago',
  'mla',
  'bibtex',
];

export const ZOT_CITATION_STYLE_LABELS: Record<ZotCitationStyle, string> = {
  apa: 'APA 7th',
  ieee: 'IEEE',
  chicago: 'Chicago (Author-Date)',
  mla: 'MLA 9th',
  bibtex: 'BibTeX',
};

export type ZotHighlightColor = 'yellow' | 'red' | 'green' | 'blue' | 'purple';

export const ZOT_HIGHLIGHT_META: Record<
  ZotHighlightColor,
  { readonly label: string; readonly hex: string; readonly bgLight: string; readonly bgDark: string }
> = {
  yellow: {
    label: 'Key Finding',
    hex: '#eab308',
    bgLight: 'rgba(250, 204, 21, 0.22)',
    bgDark: 'rgba(250, 204, 21, 0.16)',
  },
  red: {
    label: 'Critique / Gap',
    hex: '#dc2626',
    bgLight: 'rgba(239, 68, 68, 0.16)',
    bgDark: 'rgba(248, 113, 113, 0.18)',
  },
  green: {
    label: 'Methodology',
    hex: '#16a34a',
    bgLight: 'rgba(34, 197, 94, 0.17)',
    bgDark: 'rgba(74, 222, 128, 0.16)',
  },
  blue: {
    label: 'Definition',
    hex: '#2563eb',
    bgLight: 'rgba(59, 130, 246, 0.17)',
    bgDark: 'rgba(96, 165, 250, 0.18)',
  },
  purple: {
    label: 'Related Work',
    hex: '#9333ea',
    bgLight: 'rgba(168, 85, 247, 0.17)',
    bgDark: 'rgba(192, 132, 252, 0.18)',
  },
};

export const ZOT_TAG_PALETTE: readonly string[] = [
  '#cc2936',
  '#2ea8e5',
  '#2e9e5b',
  '#d4a017',
  '#7c5cdb',
  '#e67e22',
  '#d63384',
  '#0d9488',
  '#64748b',
];

export interface ZotCreator {
  readonly firstName: string;
  readonly lastName: string;
  readonly role: 'author' | 'editor';
}

export interface ZotNote {
  readonly id: string;
  readonly zoteroKey?: string;
  readonly zoteroVersion?: number;
  readonly parentItem?: string;
  readonly title: string;
  readonly content: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly aiGenerated?: boolean;
}

export interface ZotAttachment {
  readonly id: string;
  readonly zoteroKey: string;
  readonly parentItem?: string;
  readonly title: string;
  readonly filename: string;
  readonly contentType: string;
  readonly linkMode: string;
  readonly md5?: string;
  readonly mtime?: number;
  readonly version?: number;
  readonly sizeBytes?: number;
  readonly textExcerpt?: string;
  readonly pdfHeaderValid?: boolean;
  readonly pdfVersion?: string;
}

export interface ZotAnnotation {
  readonly id: string;
  readonly color: ZotHighlightColor;
  readonly page: string;
  readonly quote: string;
  readonly comment: string;
  readonly createdAt: string;
}

export interface ZotCollection {
  readonly id: string;
  readonly zoteroKey?: string;
  readonly zoteroVersion?: number;
  readonly name: string;
  readonly parentId: string | null;
  readonly createdAt: string;
}

export interface ZotReference {
  readonly id: string;
  readonly zoteroKey?: string;
  readonly zoteroVersion?: number;
  readonly parentItem?: string;
  readonly citeKey: string;
  readonly itemType: ZotItemType;
  readonly title: string;
  readonly creators: readonly ZotCreator[];
  readonly year: number | null;
  readonly date?: string;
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
  readonly collectionIds: readonly string[];
  readonly tags: readonly string[];
  readonly notes: readonly ZotNote[];
  readonly attachments?: readonly ZotAttachment[];
  readonly annotations: readonly ZotAnnotation[];
  readonly starred?: boolean;
  readonly dateAdded: string;
  readonly dateModified: string;
}

export type ZotSortField = 'title' | 'creator' | 'year' | 'itemType' | 'venue' | 'dateAdded';
export type ZotSortDirection = 'asc' | 'desc';
export type ZotThemeMode = 'auto' | 'light' | 'dark';
export type ZotLibrarySource = 'offline-local' | 'zotero-local-api' | 'zotero-web-api';

export interface ZotLibrary {
  readonly version: 1;
  readonly source?: ZotLibrarySource;
  readonly libraryVersion?: number | null;
  readonly collections: readonly ZotCollection[];
  readonly items: readonly ZotReference[];
  readonly tagColors: Readonly<Record<string, string>>;
  readonly citationStyle: ZotCitationStyle;
  readonly theme: ZotThemeMode;
}

export type ZotCollectionScope = 'all' | 'unfiled' | 'starred' | string;

export interface ZotFilterQuery {
  readonly collectionScope: ZotCollectionScope;
  readonly selectedTags: readonly string[];
  readonly searchQuery: string;
  readonly itemType?: ZotItemType | 'all';
  readonly sortField: ZotSortField;
  readonly sortDirection: ZotSortDirection;
}
