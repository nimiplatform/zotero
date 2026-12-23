import { generateCiteKey } from './bibtex';
import type {
  ZotAttachment,
  ZotCollection,
  ZotCreator,
  ZotItemType,
  ZotNote,
  ZotReference,
} from './types';

export const DEFAULT_ZOTERO_LOCAL_URL = 'http://127.0.0.1:23119';
export const DEFAULT_ZOTERO_WEB_URL = 'https://api.zotero.org';
export const ZOTERO_CONNECTION_ID_HEADER = 'x-zotero-connection-id';

export type ZoteroApiMode = 'local' | 'web';

export interface ZoteroElectronHostBridge {
  connect(payload: {
    mode: ZoteroApiMode;
    baseUrl: string;
    userId?: string;
    apiKey?: string;
  }): Promise<{
    mode: ZoteroApiMode;
    baseUrl: string;
    serverOrigin: string;
    userId: string;
    hasApiKey: boolean;
    connectedAt: string;
    connectionId: string;
    sessionOnly: boolean;
    libraryVersion: number | null;
    proxyBaseUrl: string;
  }>;
  disconnect(): Promise<{ ok: boolean }>;
  getConnection(): Promise<{
    mode: ZoteroApiMode;
    baseUrl: string;
    serverOrigin: string;
    userId: string;
    hasApiKey: boolean;
    connectedAt: string;
    connectionId: string;
    sessionOnly: boolean;
    libraryVersion: number | null;
    proxyBaseUrl: string;
  } | null>;
  testConnection(payload: {
    mode: ZoteroApiMode;
    baseUrl: string;
    userId?: string;
    apiKey?: string;
  }): Promise<{
    mode: ZoteroApiMode;
    baseUrl: string;
    serverOrigin: string;
    userId: string;
    libraryVersion: number | null;
  }>;
}

export function getZoteroElectronHost(): ZoteroElectronHostBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (
    window as Window & { zoteroNimiHost?: ZoteroElectronHostBridge }
  ).zoteroNimiHost;
  return candidate && typeof candidate.connect === 'function' ? candidate : null;
}

export interface ZoteroEndpointConfig {
  readonly mode: ZoteroApiMode;
  readonly baseUrl: string;
  readonly fetchBaseUrl: string;
  readonly userId: string;
  /** Session-only in-memory API key when running without Electron proxy; NEVER persisted to localStorage. */
  readonly apiKey?: string | null;
  readonly connectionId?: string | null;
  readonly sessionOnly?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export class ZoteroVersionConflictError extends Error {
  readonly statusCode = 412;
  readonly latestVersion: number | null;

  constructor(message: string, latestVersion: number | null = null) {
    super(message);
    this.name = 'ZoteroVersionConflictError';
    this.latestVersion = latestVersion;
  }
}

export function scrubZoteroSecrets(input: string, activeApiKey?: string | null): string {
  let out = input;
  if (activeApiKey && activeApiKey.trim().length >= 4) {
    out = out.split(activeApiKey.trim()).join('[REDACTED_ZOTERO_KEY]');
  }
  out = out.replace(
    /\b(?:zotero-api-key|api[_-]?key|authorization)\s*[:=]\s*(?:bearer\s+)?[A-Za-z0-9._~+/=-]{6,}/giu,
    '[REDACTED_ZOTERO_CREDENTIAL]',
  );
  return out;
}

function buildApiPrefix(config: ZoteroEndpointConfig): string {
  const root = config.fetchBaseUrl.replace(/\/+$/u, '');
  return config.mode === 'local'
    ? `${root}/api/users/0`
    : `${root}/users/${encodeURIComponent(config.userId)}`;
}

function buildRequestHeaders(
  config: ZoteroEndpointConfig,
  extra: Record<string, string> = {},
): HeadersInit {
  const headers: Record<string, string> = {
    accept: 'application/json',
    'Zotero-API-Version': '3',
    ...extra,
  };
  if (config.connectionId) {
    headers[ZOTERO_CONNECTION_ID_HEADER] = config.connectionId;
  } else if (config.mode === 'web' && config.apiKey) {
    headers['Zotero-API-Key'] = config.apiKey;
  }
  return headers;
}

function parseHeaderVersion(headers: Headers): number | null {
  const raw = headers.get('last-modified-version');
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function mapZoteroItemType(rawType: unknown): ZotItemType {
  switch (rawType) {
    case 'journalArticle':
      return 'journalArticle';
    case 'conferencePaper':
      return 'conferencePaper';
    case 'book':
    case 'bookSection':
      return 'book';
    case 'preprint':
    case 'manuscript':
    case 'report':
      return 'preprint';
    case 'thesis':
      return 'thesis';
    case 'webpage':
    case 'blogPost':
    default:
      return 'webpage';
  }
}

function extractYearFromDate(rawDate: unknown): number | null {
  if (typeof rawDate !== 'string') return null;
  const match = /\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/u.exec(rawDate);
  return match ? Number.parseInt(match[1]!, 10) : null;
}

function stripHtmlTags(rawHtml: string): string {
  return rawHtml
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:p|div|li|h[1-6])>/giu, '\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;');
}

function parseZoteroCreators(rawCreators: unknown): ZotCreator[] {
  if (!Array.isArray(rawCreators)) return [];
  const out: ZotCreator[] = [];
  for (const item of rawCreators) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const role: 'author' | 'editor' = obj.creatorType === 'editor' ? 'editor' : 'author';
    const lastName =
      typeof obj.lastName === 'string' && obj.lastName.trim()
        ? obj.lastName.trim()
        : typeof obj.name === 'string'
          ? obj.name.trim()
          : '';
    const firstName = typeof obj.firstName === 'string' ? obj.firstName.trim() : '';
    if (lastName) {
      out.push({ firstName, lastName, role });
    }
  }
  return out;
}

function parseZoteroTags(rawTags: unknown): string[] {
  if (!Array.isArray(rawTags)) return [];
  const out: string[] = [];
  for (const item of rawTags) {
    if (typeof item === 'string' && item.trim()) {
      out.push(item.trim());
    } else if (item && typeof item === 'object') {
      const tag = (item as Record<string, unknown>).tag;
      if (typeof tag === 'string' && tag.trim()) {
        out.push(tag.trim());
      }
    }
  }
  return Array.from(new Set(out));
}

/**
 * Connects via Electron's safeStorage + scoped proxy when running in Desktop,
 * or directly via HTTP with session-only in-memory credentials when running in standalone/test mode.
 */
export async function establishZoteroEndpoint(options: {
  readonly mode: ZoteroApiMode;
  readonly baseUrl: string;
  readonly userId?: string;
  readonly apiKey?: string;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<{
  readonly endpoint: ZoteroEndpointConfig;
  readonly libraryVersion: number | null;
}> {
  const mode = options.mode;
  const rawBase =
    options.baseUrl.trim() ||
    (mode === 'local' ? DEFAULT_ZOTERO_LOCAL_URL : DEFAULT_ZOTERO_WEB_URL);
  let parsed: URL;
  try {
    parsed = new URL(rawBase);
  } catch {
    throw new Error('Enter a valid Zotero API URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Zotero API URL must use http:// or https://.');
  }
  const userId = mode === 'local' ? '0' : (options.userId ?? '').trim();
  if (mode === 'web' && !/^\d{1,16}$/u.test(userId)) {
    throw new Error('Zotero Web API v3 requires a numeric User ID.');
  }
  const apiKey = mode === 'web' ? (options.apiKey ?? '').trim() : null;
  if (mode === 'web' && !apiKey) {
    throw new Error('Zotero Web API v3 requires a Personal API Key (Zotero-API-Key).');
  }

  const host = getZoteroElectronHost();
  if (host) {
    const connected = await host.connect({
      mode,
      baseUrl: parsed.origin,
      userId,
      ...(apiKey ? { apiKey } : {}),
    });
    return {
      endpoint: {
        mode: connected.mode,
        baseUrl: connected.baseUrl,
        fetchBaseUrl: connected.proxyBaseUrl,
        userId: connected.userId,
        apiKey: null,
        connectionId: connected.connectionId,
        sessionOnly: connected.sessionOnly,
        fetchImpl: options.fetchImpl,
      },
      libraryVersion: connected.libraryVersion,
    };
  }

  const endpoint: ZoteroEndpointConfig = {
    mode,
    baseUrl: parsed.origin,
    fetchBaseUrl: parsed.origin,
    userId,
    apiKey,
    sessionOnly: mode === 'web',
    fetchImpl: options.fetchImpl,
  };
  const { libraryVersion } = await fetchZoteroCollections(endpoint, options.signal);
  return { endpoint, libraryVersion };
}

export async function fetchZoteroCollections(
  config: ZoteroEndpointConfig,
  signal?: AbortSignal,
): Promise<{
  readonly collections: ZotCollection[];
  readonly libraryVersion: number | null;
}> {
  const fetchFn = config.fetchImpl ?? fetch;
  const response = await fetchFn(`${buildApiPrefix(config)}/collections`, {
    method: 'GET',
    headers: buildRequestHeaders(config),
    signal,
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error('Zotero rejected API credentials (HTTP 401/403).');
  }
  if (!response.ok) {
    throw new Error(`Zotero collections request failed (HTTP ${response.status}).`);
  }
  const libraryVersion = parseHeaderVersion(response.headers);
  const raw = (await response.json()) as unknown;
  if (!Array.isArray(raw)) {
    throw new Error('Invalid collections array returned by Zotero API.');
  }

  const collections: ZotCollection[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const data =
      obj.data && typeof obj.data === 'object'
        ? (obj.data as Record<string, unknown>)
        : obj;
    const key =
      typeof obj.key === 'string'
        ? obj.key
        : typeof data.key === 'string'
          ? data.key
          : '';
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (!key || !name) continue;
    const parent =
      typeof data.parentCollection === 'string' && data.parentCollection.trim()
        ? data.parentCollection.trim()
        : null;
    const version =
      typeof obj.version === 'number'
        ? obj.version
        : typeof data.version === 'number'
          ? data.version
          : undefined;
    collections.push({
      id: key,
      zoteroKey: key,
      ...(version !== undefined ? { zoteroVersion: version } : {}),
      name,
      parentId: parent,
      createdAt: new Date().toISOString(),
    });
  }

  return { collections, libraryVersion };
}

interface RawZoteroItemEnvelope {
  readonly key: string;
  readonly version: number;
  readonly data: Record<string, unknown>;
}

function parseRawEnvelopes(raw: unknown): RawZoteroItemEnvelope[] {
  if (!Array.isArray(raw)) return [];
  const out: RawZoteroItemEnvelope[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const data =
      obj.data && typeof obj.data === 'object'
        ? (obj.data as Record<string, unknown>)
        : obj;
    const key =
      typeof obj.key === 'string'
        ? obj.key
        : typeof data.key === 'string'
          ? data.key
          : '';
    if (!key) continue;
    const version =
      typeof obj.version === 'number'
        ? obj.version
        : typeof data.version === 'number'
          ? data.version
          : 0;
    out.push({ key, version, data });
  }
  return out;
}

function parseChildNote(env: RawZoteroItemEnvelope): ZotNote {
  const html = typeof env.data.note === 'string' ? env.data.note : '';
  const plain = stripHtmlTags(html);
  const firstLine = plain.split(/\r?\n/u)[0]?.trim() || 'Zotero Child Note';
  return {
    id: env.key,
    zoteroKey: env.key,
    zoteroVersion: env.version,
    parentItem:
      typeof env.data.parentItem === 'string' ? env.data.parentItem : undefined,
    title: firstLine.slice(0, 80),
    content: plain,
    createdAt:
      typeof env.data.dateAdded === 'string'
        ? env.data.dateAdded
        : new Date().toISOString(),
    updatedAt:
      typeof env.data.dateModified === 'string'
        ? env.data.dateModified
        : new Date().toISOString(),
  };
}

function parseChildAttachment(env: RawZoteroItemEnvelope): ZotAttachment {
  const filename =
    typeof env.data.filename === 'string' && env.data.filename.trim()
      ? env.data.filename.trim()
      : typeof env.data.title === 'string' && env.data.title.trim()
        ? env.data.title.trim()
        : `${env.key}.bin`;
  return {
    id: env.key,
    zoteroKey: env.key,
    parentItem:
      typeof env.data.parentItem === 'string' ? env.data.parentItem : undefined,
    title:
      typeof env.data.title === 'string' && env.data.title.trim()
        ? env.data.title.trim()
        : filename,
    filename,
    contentType:
      typeof env.data.contentType === 'string' && env.data.contentType.trim()
        ? env.data.contentType.trim()
        : 'application/octet-stream',
    linkMode:
      typeof env.data.linkMode === 'string' ? env.data.linkMode : 'imported_file',
    ...(typeof env.data.md5 === 'string' ? { md5: env.data.md5 } : {}),
    ...(typeof env.data.mtime === 'number' ? { mtime: env.data.mtime } : {}),
    version: env.version,
  };
}

export async function fetchZoteroItemChildren(
  config: ZoteroEndpointConfig,
  itemKey: string,
  signal?: AbortSignal,
): Promise<{
  readonly notes: ZotNote[];
  readonly attachments: ZotAttachment[];
}> {
  const fetchFn = config.fetchImpl ?? fetch;
  const response = await fetchFn(
    `${buildApiPrefix(config)}/items/${encodeURIComponent(itemKey)}/children`,
    {
      method: 'GET',
      headers: buildRequestHeaders(config),
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to fetch Zotero children for item ${itemKey} (HTTP ${response.status}).`,
    );
  }
  const envelopes = parseRawEnvelopes(await response.json());
  const notes: ZotNote[] = [];
  const attachments: ZotAttachment[] = [];

  for (const env of envelopes) {
    const itemType = env.data.itemType;
    if (itemType === 'note') {
      notes.push(parseChildNote(env));
    } else if (itemType === 'attachment') {
      attachments.push(parseChildAttachment(env));
    }
  }
  return { notes, attachments };
}

export interface InspectedZoteroAttachment {
  readonly key: string;
  readonly contentType: string;
  readonly filename: string;
  readonly sizeBytes: number;
  readonly pdfHeaderValid: boolean;
  readonly pdfVersion?: string;
  readonly textExcerpt: string;
  readonly bytes: Uint8Array;
}

/**
 * Parses PDF header (`%PDF-1.x`) and extracts readable parenthesized PDF text tokens
 * or UTF-8 plain text from real attachment bytes fetched via `/items/<key>/file`.
 */
export function inspectAttachmentBytes(
  key: string,
  bytes: Uint8Array,
  contentType: string,
  filename: string,
): InspectedZoteroAttachment {
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const pdfMatch = /^%PDF-(\d\.\d)/u.exec(latin1);
  const pdfHeaderValid = Boolean(pdfMatch);
  const pdfVersion = pdfMatch?.[1];

  let textExcerpt = '';
  if (pdfHeaderValid) {
    const tokens: string[] = [];
    const literalRe = /\(([^()\\]{2,200})\)/gu;
    let m: RegExpExecArray | null;
    while ((m = literalRe.exec(latin1)) !== null) {
      const cleaned = m[1]!.replace(/[^\x20-\x7E]/gu, ' ').trim();
      if (cleaned.length >= 2) {
        tokens.push(cleaned);
        if (tokens.length >= 80) break;
      }
    }
    textExcerpt =
      tokens.length > 0
        ? tokens.join(' ').slice(0, 1600)
        : `Valid PDF ${pdfVersion ?? ''} document (${bytes.byteLength} bytes; compressed or image-only text streams).`;
  } else if (
    contentType.startsWith('text/') ||
    contentType.includes('json') ||
    contentType.includes('xml') ||
    filename.endsWith('.txt') ||
    filename.endsWith('.md') ||
    filename.endsWith('.html')
  ) {
    const rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    textExcerpt = contentType.includes('html')
      ? stripHtmlTags(rawText).slice(0, 1600)
      : rawText.slice(0, 1600);
  } else {
    textExcerpt = `Binary attachment (${contentType}, ${bytes.byteLength} bytes).`;
  }

  return {
    key,
    contentType,
    filename,
    sizeBytes: bytes.byteLength,
    pdfHeaderValid,
    ...(pdfVersion ? { pdfVersion } : {}),
    textExcerpt,
    bytes,
  };
}

export async function fetchZoteroAttachmentFile(
  config: ZoteroEndpointConfig,
  attachment: Pick<ZotAttachment, 'zoteroKey' | 'filename' | 'contentType'>,
  signal?: AbortSignal,
): Promise<InspectedZoteroAttachment> {
  const fetchFn = config.fetchImpl ?? fetch;
  const response = await fetchFn(
    `${buildApiPrefix(config)}/items/${encodeURIComponent(attachment.zoteroKey)}/file`,
    {
      method: 'GET',
      headers: buildRequestHeaders(config, { accept: '*/*' }),
      signal,
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to fetch Zotero attachment file ${attachment.filename} (HTTP ${response.status}).`,
    );
  }
  const contentType =
    response.headers.get('content-type')?.split(';')[0]?.trim() ||
    attachment.contentType ||
    'application/octet-stream';
  const bytes = new Uint8Array(await response.arrayBuffer());
  return inspectAttachmentBytes(
    attachment.zoteroKey,
    bytes,
    contentType,
    attachment.filename,
  );
}

/**
 * Syncs collections, top-level bibliographic items, and child notes/attachments from
 * a real Zotero Local API (`127.0.0.1:23119`) or Zotero Web API v3 (`api.zotero.org`).
 */
export async function syncZoteroLibrary(
  config: ZoteroEndpointConfig,
  options: { readonly limit?: number; readonly signal?: AbortSignal } = {},
): Promise<{
  readonly collections: ZotCollection[];
  readonly items: ZotReference[];
  readonly libraryVersion: number | null;
}> {
  const fetchFn = config.fetchImpl ?? fetch;
  const limit = Math.max(1, Math.min(200, options.limit ?? 100));

  const [colResult, itemsResp] = await Promise.all([
    fetchZoteroCollections(config, options.signal),
    fetchFn(`${buildApiPrefix(config)}/items?limit=${limit}`, {
      method: 'GET',
      headers: buildRequestHeaders(config),
      signal: options.signal,
    }),
  ]);

  if (!itemsResp.ok) {
    throw new Error(`Zotero items request failed (HTTP ${itemsResp.status}).`);
  }
  const itemsVersion = parseHeaderVersion(itemsResp.headers);
  const libraryVersion = itemsVersion ?? colResult.libraryVersion;
  const allEnvelopes = parseRawEnvelopes(await itemsResp.json());

  const notesByParent = new Map<string, ZotNote[]>();
  const attachmentsByParent = new Map<string, ZotAttachment[]>();
  const topLevelEnvelopes: RawZoteroItemEnvelope[] = [];

  for (const env of allEnvelopes) {
    const rawType = env.data.itemType;
    const parentItem =
      typeof env.data.parentItem === 'string' && env.data.parentItem.trim()
        ? env.data.parentItem.trim()
        : null;
    if (rawType === 'note' && parentItem) {
      const list = notesByParent.get(parentItem) ?? [];
      list.push(parseChildNote(env));
      notesByParent.set(parentItem, list);
    } else if (rawType === 'attachment' && parentItem) {
      const list = attachmentsByParent.get(parentItem) ?? [];
      list.push(parseChildAttachment(env));
      attachmentsByParent.set(parentItem, list);
    } else if (rawType !== 'note' && rawType !== 'attachment' && rawType !== 'annotation') {
      topLevelEnvelopes.push(env);
    }
  }

  // Hydrate children explicitly for top-level items that did not arrive inline in `/items`
  await Promise.all(
    topLevelEnvelopes.map(async (env) => {
      if (notesByParent.has(env.key) || attachmentsByParent.has(env.key)) {
        return;
      }
      try {
        const children = await fetchZoteroItemChildren(
          config,
          env.key,
          options.signal,
        );
        if (children.notes.length > 0) notesByParent.set(env.key, children.notes);
        if (children.attachments.length > 0) {
          attachmentsByParent.set(env.key, children.attachments);
        }
      } catch {
        // Item may have zero children or endpoint may return 404 when no children exist.
      }
    }),
  );

  const items: ZotReference[] = topLevelEnvelopes.map((env) => {
    const d = env.data;
    const itemType = mapZoteroItemType(d.itemType);
    const title =
      typeof d.title === 'string' && d.title.trim() ? d.title.trim() : '(Untitled)';
    const creators = parseZoteroCreators(d.creators);
    const dateStr = typeof d.date === 'string' ? d.date.trim() : undefined;
    const year = extractYearFromDate(dateStr);
    const venue =
      (typeof d.publicationTitle === 'string' && d.publicationTitle.trim()) ||
      (typeof d.proceedingsTitle === 'string' && d.proceedingsTitle.trim()) ||
      (typeof d.conferenceName === 'string' && d.conferenceName.trim()) ||
      (typeof d.bookTitle === 'string' && d.bookTitle.trim()) ||
      (typeof d.publisher === 'string' && d.publisher.trim()) ||
      '';
    const doi =
      typeof d.DOI === 'string' && d.DOI.trim()
        ? d.DOI.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//iu, '')
        : undefined;
    const collectionIds = Array.isArray(d.collections)
      ? d.collections.filter((c): c is string => typeof c === 'string')
      : [];
    const nowIso = new Date().toISOString();

    return {
      id: env.key,
      zoteroKey: env.key,
      zoteroVersion: env.version,
      citeKey: generateCiteKey(creators, year, title),
      itemType,
      title,
      creators,
      year,
      ...(dateStr ? { date: dateStr } : {}),
      venue,
      ...(typeof d.publisher === 'string' && d.publisher.trim()
        ? { publisher: d.publisher.trim() }
        : {}),
      ...(typeof d.volume === 'string' && d.volume.trim() ? { volume: d.volume.trim() } : {}),
      ...(typeof d.issue === 'string' && d.issue.trim() ? { issue: d.issue.trim() } : {}),
      ...(typeof d.pages === 'string' && d.pages.trim() ? { pages: d.pages.trim() } : {}),
      ...(doi ? { doi } : {}),
      ...(typeof d.url === 'string' && d.url.trim() ? { url: d.url.trim() } : {}),
      ...(typeof d.ISBN === 'string' && d.ISBN.trim() ? { isbn: d.ISBN.trim() } : {}),
      abstractNote: typeof d.abstractNote === 'string' ? d.abstractNote : '',
      collectionIds,
      tags: parseZoteroTags(d.tags),
      notes: notesByParent.get(env.key) ?? [],
      attachments: attachmentsByParent.get(env.key) ?? [],
      annotations: [],
      starred: false,
      dateAdded: typeof d.dateAdded === 'string' ? d.dateAdded : nowIso,
      dateModified: typeof d.dateModified === 'string' ? d.dateModified : nowIso,
    };
  });

  return {
    collections: colResult.collections,
    items,
    libraryVersion,
  };
}

/**
 * Creates a child note under a Zotero Web API v3 item with `If-Unmodified-Since-Version`
 * optimistic concurrency protection (`POST /users/<userId>/items`).
 */
export async function createZoteroChildNote(
  config: ZoteroEndpointConfig,
  payload: {
    readonly parentItemKey: string;
    readonly title: string;
    readonly content: string;
    readonly tags?: readonly string[];
    readonly expectedLibraryVersion?: number | null;
  },
  signal?: AbortSignal,
): Promise<{
  readonly note: ZotNote;
  readonly libraryVersion: number | null;
}> {
  if (config.mode !== 'web') {
    throw new Error(
      'Zotero 7 Desktop Local API is read-only. Connect via Zotero Web API v3 to write notes back.',
    );
  }
  const fetchFn = config.fetchImpl ?? fetch;
  const noteHtml = `<p><strong>${escapeHtml(payload.title)}</strong></p><p>${escapeHtml(payload.content).replace(/\n/gu, '<br/>')}</p>`;
  const extraHeaders: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (
    typeof payload.expectedLibraryVersion === 'number' &&
    Number.isFinite(payload.expectedLibraryVersion)
  ) {
    extraHeaders['If-Unmodified-Since-Version'] = String(
      Math.trunc(payload.expectedLibraryVersion),
    );
  }

  const response = await fetchFn(`${buildApiPrefix(config)}/items`, {
    method: 'POST',
    headers: buildRequestHeaders(config, extraHeaders),
    body: JSON.stringify([
      {
        itemType: 'note',
        parentItem: payload.parentItemKey,
        note: noteHtml,
        tags: (payload.tags ?? []).map((tag) => ({ tag })),
      },
    ]),
    signal,
  });

  const latestVersion = parseHeaderVersion(response.headers);
  if (response.status === 412) {
    throw new ZoteroVersionConflictError(
      'Zotero library version changed remotely (HTTP 412 Precondition Failed). Refresh library before writing.',
      latestVersion,
    );
  }
  if (!response.ok) {
    throw new Error(`Failed to create Zotero child note (HTTP ${response.status}).`);
  }

  const body = (await response.json()) as {
    successful?: Record<string, { key?: string; version?: number }>;
    success?: Record<string, string>;
  };
  const createdKey =
    body.successful?.['0']?.key ?? body.success?.['0'] ?? `note-${Date.now()}`;
  const createdVersion =
    body.successful?.['0']?.version ?? latestVersion ?? 1;
  const now = new Date().toISOString();

  return {
    note: {
      id: createdKey,
      zoteroKey: createdKey,
      zoteroVersion: createdVersion,
      parentItem: payload.parentItemKey,
      title: payload.title,
      content: payload.content,
      createdAt: now,
      updatedAt: now,
    },
    libraryVersion: latestVersion ?? createdVersion,
  };
}

/**
 * Updates an existing Zotero Web API v3 item or child note with strict
 * `If-Unmodified-Since-Version` concurrency guard (`PATCH /users/<userId>/items/<key>`).
 */
export async function patchZoteroItem(
  config: ZoteroEndpointConfig,
  payload: {
    readonly itemKey: string;
    readonly expectedVersion: number;
    readonly patch: Readonly<Record<string, unknown>>;
  },
  signal?: AbortSignal,
): Promise<{ readonly nextVersion: number | null }> {
  if (config.mode !== 'web') {
    throw new Error(
      'Zotero 7 Desktop Local API is read-only. Connect via Zotero Web API v3 to update items.',
    );
  }
  const fetchFn = config.fetchImpl ?? fetch;
  const response = await fetchFn(
    `${buildApiPrefix(config)}/items/${encodeURIComponent(payload.itemKey)}`,
    {
      method: 'PATCH',
      headers: buildRequestHeaders(config, {
        'content-type': 'application/json',
        'If-Unmodified-Since-Version': String(Math.trunc(payload.expectedVersion)),
      }),
      body: JSON.stringify(payload.patch),
      signal,
    },
  );
  const latestVersion = parseHeaderVersion(response.headers);
  if (response.status === 412) {
    throw new ZoteroVersionConflictError(
      `Zotero item ${payload.itemKey} was modified remotely (HTTP 412 Precondition Failed). Refresh before retrying.`,
      latestVersion,
    );
  }
  if (!response.ok) {
    throw new Error(`Failed to update Zotero item ${payload.itemKey} (HTTP ${response.status}).`);
  }
  return { nextVersion: latestVersion ?? payload.expectedVersion + 1 };
}
