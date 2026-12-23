import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const ZOTERO_PROXY_PREFIX = '/_zotero_proxy';
export const DEFAULT_ZOTERO_LOCAL_URL = 'http://127.0.0.1:23119';
export const DEFAULT_ZOTERO_WEB_URL = 'https://api.zotero.org';
export const ZOTERO_CONNECTION_ID_HEADER = 'x-zotero-connection-id';

export type ZoteroApiMode = 'local' | 'web';

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function canonicalFileKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

const fileOperationQueues = new Map<string, Promise<unknown>>();

function enqueueFileOperation<T>(filePath: string, task: () => Promise<T>): Promise<T> {
  const key = canonicalFileKey(filePath);
  const previous = fileOperationQueues.get(key) ?? Promise.resolve();
  const next = previous.then(task, task);
  const cleanup = next
    .then(
      () => undefined,
      () => undefined,
    )
    .then(() => {
      if (fileOperationQueues.get(key) === cleanup) {
        fileOperationQueues.delete(key);
      }
    });
  fileOperationQueues.set(key, cleanup);
  return next;
}

async function atomicWriteFile0600(filePath: string, content: string): Promise<void> {
  await enqueueFileOperation(filePath, async () => {
    const dir = path.dirname(filePath);
    await mkdir(dir, { mode: 0o700, recursive: true });
    const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${randomUUID()}`;
    try {
      await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
      await chmod(tempPath, 0o600).catch(() => undefined);
      await rename(tempPath, filePath);
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      throw error;
    }
  });
}

async function serializedReadFile(filePath: string): Promise<string> {
  return enqueueFileOperation(filePath, () => readFile(filePath, 'utf8'));
}

async function serializedRemoveFile(filePath: string): Promise<void> {
  await enqueueFileOperation(filePath, async () => {
    await rm(filePath, { force: true });
  });
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'zotero.invalid',
  'instance-data',
  'metadata',
  'metadata.google.internal',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_FILE_REDIRECT_HOPS = 3;

export class ZoteroProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ZoteroProxyValidationError';
    this.statusCode = statusCode;
  }
}

export function isLoopbackHostname(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) return true;
  return /^127\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/u.test(
    host,
  );
}

export function validateZoteroApiKey(rawKey: string): string {
  if (typeof rawKey !== 'string') {
    throw new ZoteroProxyValidationError('Zotero API key must be a string.');
  }
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 512 || hasControlChars(trimmed) || /\s/u.test(trimmed)) {
    throw new ZoteroProxyValidationError('Zotero API key is empty or contains invalid characters.');
  }
  return trimmed;
}

export function validateZoteroUserId(rawUserId: string, mode: ZoteroApiMode): string {
  if (mode === 'local') {
    return '0';
  }
  const trimmed = rawUserId.trim();
  if (!/^\d{1,16}$/u.test(trimmed)) {
    throw new ZoteroProxyValidationError('Zotero Web API userId must be a numeric Zotero user ID.');
  }
  return trimmed;
}

export function validateZoteroBaseUrl(
  rawUrl: string,
  mode: ZoteroApiMode,
): { readonly baseUrl: string; readonly origin: string } {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || hasControlChars(rawUrl)) {
    throw new ZoteroProxyValidationError('Zotero API URL must be a valid HTTP(S) URL.');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ZoteroProxyValidationError('Invalid Zotero API URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ZoteroProxyValidationError('Zotero API URL must use http:// or https://.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ZoteroProxyValidationError('Zotero API URL must not include credentials, query, or hash.');
  }
  const host = parsed.hostname.toLowerCase();
  if (BLOCKED_METADATA_HOSTS.has(host)) {
    throw new ZoteroProxyValidationError('Blocked metadata or reserved host address.', 403);
  }

  const loopback = isLoopbackHostname(host);
  if (mode === 'local') {
    if (!loopback) {
      throw new ZoteroProxyValidationError(
        'Zotero Desktop Local API is strictly limited to loopback (127.0.0.1 / localhost / [::1]).',
        403,
      );
    }
  } else {
    // Zotero Web API v3: allow official api.zotero.org over HTTPS, or loopback for local test/proxy servers
    const isOfficialWeb = parsed.protocol === 'https:' && host === 'api.zotero.org';
    if (!isOfficialWeb && !loopback) {
      throw new ZoteroProxyValidationError(
        'Zotero Web API v3 endpoint must be https://api.zotero.org or a loopback test server.',
        403,
      );
    }
  }

  return {
    baseUrl: parsed.origin,
    origin: parsed.origin,
  };
}

export interface ZoteroSecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export interface ZoteroConnectionProfile {
  readonly mode: ZoteroApiMode;
  readonly baseUrl: string;
  readonly serverOrigin: string;
  readonly userId: string;
  readonly apiKey: string | null;
  readonly connectedAt: string;
  readonly connectionId: string;
  readonly sessionOnly: boolean;
  readonly libraryVersion: number | null;
}

export interface ZoteroPublicConnectionProfile {
  readonly mode: ZoteroApiMode;
  readonly baseUrl: string;
  readonly serverOrigin: string;
  readonly userId: string;
  readonly hasApiKey: boolean;
  readonly connectedAt: string;
  readonly connectionId: string;
  readonly sessionOnly: boolean;
  readonly libraryVersion: number | null;
}

export function isZoteroProxyPathname(pathname: string): boolean {
  return pathname === ZOTERO_PROXY_PREFIX || pathname.startsWith(`${ZOTERO_PROXY_PREFIX}/`);
}

export function encodeZoteroProxyBaseUrl(serverOrigin: string, rendererOrigin: string): string {
  const normalized = new URL(serverOrigin).origin;
  const encodedOrigin = Buffer.from(normalized, 'utf8').toString('base64url');
  return `${rendererOrigin.replace(/\/+$/u, '')}${ZOTERO_PROXY_PREFIX}/${encodedOrigin}`;
}

export function isAllowedZoteroRoute(
  mode: ZoteroApiMode,
  userId: string,
  method: string,
  pathname: string,
): boolean {
  const m = method.toUpperCase();
  if (pathname.includes('..') || pathname.includes('\0')) return false;
  const prefix = mode === 'local' ? '/api/users/0' : `/users/${userId}`;
  if (!pathname.startsWith(`${prefix}/`)) return false;
  const tail = pathname.slice(prefix.length);

  if (m === 'GET') {
    if (tail === '/collections' || tail === '/collections/') return true;
    if (tail === '/items' || tail === '/items/' || tail === '/items/top') return true;
    if (/^\/items\/[A-Za-z0-9_-]{1,32}$/u.test(tail)) return true;
    if (/^\/items\/[A-Za-z0-9_-]{1,32}\/children$/u.test(tail)) return true;
    if (/^\/items\/[A-Za-z0-9_-]{1,32}\/file$/u.test(tail)) return true;
    return false;
  }

  // Write routes ONLY permitted in Web API v3 mode (Zotero 7 Local API is read-only)
  if (mode === 'web') {
    if (m === 'POST' && (tail === '/items' || tail === '/items/')) return true;
    if (m === 'PATCH' && /^\/items\/[A-Za-z0-9_-]{1,32}$/u.test(tail)) return true;
  }

  return false;
}

export function parseZoteroProxyTarget(requestUrl: string): {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly apiPathname: string;
} {
  const url = new URL(requestUrl);
  if (!isZoteroProxyPathname(url.pathname)) {
    throw new ZoteroProxyValidationError('Not a Zotero proxy path.', 404);
  }
  const rest = url.pathname.slice(ZOTERO_PROXY_PREFIX.length);
  const slashIdx = rest.indexOf('/', 1);
  if (!rest.startsWith('/') || slashIdx === -1) {
    throw new ZoteroProxyValidationError('Malformed Zotero proxy URL.', 400);
  }
  const encodedOrigin = rest.slice(1, slashIdx);
  const apiPathname = rest.slice(slashIdx);
  let decodedOrigin: string;
  try {
    decodedOrigin = Buffer.from(encodedOrigin, 'base64url').toString('utf8');
  } catch {
    throw new ZoteroProxyValidationError('Invalid encoded Zotero origin.', 400);
  }
  const parsedOrigin = new URL(decodedOrigin);
  if (parsedOrigin.origin !== decodedOrigin) {
    throw new ZoteroProxyValidationError('Proxy target must be a canonical origin.', 400);
  }
  const targetUrl = new URL(`${apiPathname}${url.search}`, parsedOrigin.origin);
  if (targetUrl.origin !== parsedOrigin.origin) {
    throw new ZoteroProxyValidationError('Proxy path attempted origin escape.', 403);
  }
  return {
    targetOrigin: parsedOrigin.origin,
    targetUrl,
    apiPathname: targetUrl.pathname,
  };
}

export class ZoteroOriginAllowlist {
  private readonly origins = new Set<string>();

  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    this.origins.clear();
    try {
      const raw = await serializedReadFile(this.filePath);
      const parsed = JSON.parse(raw) as { origins?: unknown };
      if (Array.isArray(parsed?.origins)) {
        for (const item of parsed.origins) {
          if (typeof item === 'string' && item.trim()) {
            try {
              const u = new URL(item);
              if (u.protocol === 'http:' || u.protocol === 'https:') {
                this.origins.add(u.origin);
              }
            } catch {
              // ignore
            }
          }
        }
      }
    } catch {
      // missing on first run
    }
  }

  isAllowed(origin: string): boolean {
    return this.origins.has(origin);
  }

  async syncOrigins(nextOrigins: readonly string[]): Promise<void> {
    this.origins.clear();
    for (const item of nextOrigins) {
      try {
        this.origins.add(new URL(item).origin);
      } catch {
        // ignore
      }
    }
    if (this.origins.size === 0) {
      await serializedRemoveFile(this.filePath);
      return;
    }
    await atomicWriteFile0600(
      this.filePath,
      `${JSON.stringify({ origins: [...this.origins] }, null, 2)}\n`,
    );
  }
}

interface PersistedConnectionRecord {
  readonly mode: ZoteroApiMode;
  readonly baseUrl: string;
  readonly userId: string;
  readonly encryptedApiKey?: string;
  readonly connectedAt: string;
  readonly connectionId: string;
  readonly libraryVersion: number | null;
}

export class ZoteroConnectionStore {
  private current: ZoteroConnectionProfile | null = null;

  constructor(
    private readonly filePath: string,
    private readonly allowlist: ZoteroOriginAllowlist,
    private readonly cipher: ZoteroSecretCipher,
  ) {}

  get(): ZoteroConnectionProfile | null {
    return this.current;
  }

  getPublicProfile(): ZoteroPublicConnectionProfile | null {
    if (!this.current) return null;
    return {
      mode: this.current.mode,
      baseUrl: this.current.baseUrl,
      serverOrigin: this.current.serverOrigin,
      userId: this.current.userId,
      hasApiKey: Boolean(this.current.apiKey),
      connectedAt: this.current.connectedAt,
      connectionId: this.current.connectionId,
      sessionOnly: this.current.sessionOnly,
      libraryVersion: this.current.libraryVersion,
    };
  }

  async load(): Promise<ZoteroConnectionProfile | null> {
    this.current = null;
    try {
      const raw = await serializedReadFile(this.filePath);
      const parsed = JSON.parse(raw) as Partial<PersistedConnectionRecord>;
      if (!parsed || (parsed.mode !== 'local' && parsed.mode !== 'web')) {
        return null;
      }
      if (typeof parsed.baseUrl !== 'string') return null;
      const { baseUrl, origin } = validateZoteroBaseUrl(parsed.baseUrl, parsed.mode);
      const userId = validateZoteroUserId(
        typeof parsed.userId === 'string' ? parsed.userId : '0',
        parsed.mode,
      );

      let apiKey: string | null = null;
      let sessionOnly = false;
      if (parsed.mode === 'web') {
        if (typeof parsed.encryptedApiKey === 'string' && parsed.encryptedApiKey && this.cipher.isAvailable()) {
          try {
            apiKey = validateZoteroApiKey(this.cipher.decrypt(parsed.encryptedApiKey));
          } catch {
            // Cannot decrypt key -> require explicit reconnect, do not activate half-auth profile.
            return null;
          }
        } else {
          // Session-only web connection cannot auto-restore without key
          return null;
        }
      }

      this.current = {
        mode: parsed.mode,
        baseUrl,
        serverOrigin: origin,
        userId,
        apiKey,
        connectedAt:
          typeof parsed.connectedAt === 'string' ? parsed.connectedAt : new Date().toISOString(),
        connectionId:
          typeof parsed.connectionId === 'string' && parsed.connectionId.trim()
            ? parsed.connectionId
            : randomUUID(),
        sessionOnly,
        libraryVersion:
          typeof parsed.libraryVersion === 'number' && Number.isFinite(parsed.libraryVersion)
            ? parsed.libraryVersion
            : null,
      };
      await this.allowlist.syncOrigins([origin]);
      return this.current;
    } catch {
      return null;
    }
  }

  async save(options: {
    readonly mode: ZoteroApiMode;
    readonly baseUrl: string;
    readonly userId: string;
    readonly apiKey: string | null;
    readonly libraryVersion: number | null;
  }): Promise<ZoteroConnectionProfile> {
    const { baseUrl, origin } = validateZoteroBaseUrl(options.baseUrl, options.mode);
    const userId = validateZoteroUserId(options.userId, options.mode);
    const cleanKey =
      options.mode === 'web'
        ? validateZoteroApiKey(options.apiKey ?? '')
        : null;

    const canEncrypt = cleanKey !== null && this.cipher.isAvailable();
    const sessionOnly = options.mode === 'web' && !canEncrypt;

    const profile: ZoteroConnectionProfile = {
      mode: options.mode,
      baseUrl,
      serverOrigin: origin,
      userId,
      apiKey: cleanKey,
      connectedAt: new Date().toISOString(),
      connectionId: randomUUID(),
      sessionOnly,
      libraryVersion: options.libraryVersion,
    };

    this.current = profile;
    await this.allowlist.syncOrigins([origin]);

    const record: PersistedConnectionRecord = {
      mode: profile.mode,
      baseUrl: profile.baseUrl,
      userId: profile.userId,
      ...(canEncrypt && cleanKey ? { encryptedApiKey: this.cipher.encrypt(cleanKey) } : {}),
      connectedAt: profile.connectedAt,
      connectionId: profile.connectionId,
      libraryVersion: profile.libraryVersion,
    };
    await atomicWriteFile0600(this.filePath, `${JSON.stringify(record, null, 2)}\n`);
    return profile;
  }

  async clear(): Promise<void> {
    this.current = null;
    await this.allowlist.syncOrigins([]);
    await serializedRemoveFile(this.filePath);
  }
}

export async function verifyZoteroConnection(options: {
  readonly mode: ZoteroApiMode;
  readonly baseUrl: string;
  readonly userId?: string;
  readonly apiKey?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<{
  readonly mode: ZoteroApiMode;
  readonly baseUrl: string;
  readonly serverOrigin: string;
  readonly userId: string;
  readonly libraryVersion: number | null;
}> {
  const { baseUrl, origin } = validateZoteroBaseUrl(options.baseUrl, options.mode);
  const userId = validateZoteroUserId(options.userId ?? '0', options.mode);
  const cleanKey =
    options.mode === 'web' ? validateZoteroApiKey(options.apiKey ?? '') : null;

  const probePath =
    options.mode === 'local'
      ? '/api/users/0/collections?limit=1'
      : `/users/${userId}/collections?limit=1`;

  const headers: Record<string, string> = {
    accept: 'application/json',
    'Zotero-API-Version': '3',
  };
  if (cleanKey) {
    headers['Zotero-API-Key'] = cleanKey;
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    const response = await fetchFn(`${origin}${probePath}`, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 403) {
      throw new ZoteroProxyValidationError(
        'Zotero rejected the API key or user ID (HTTP 401/403). Check your Zotero-API-Key permissions.',
        response.status,
      );
    }
    if (!response.ok) {
      throw new ZoteroProxyValidationError(
        `Zotero server returned HTTP ${response.status} while verifying library access.`,
        response.status,
      );
    }
    const rawVersion = response.headers.get('last-modified-version');
    const parsedVersion = rawVersion ? Number.parseInt(rawVersion, 10) : Number.NaN;
    return {
      mode: options.mode,
      baseUrl,
      serverOrigin: origin,
      userId,
      libraryVersion: Number.isFinite(parsedVersion) ? parsedVersion : null,
    };
  } catch (error) {
    if (error instanceof ZoteroProxyValidationError) {
      throw error;
    }
    const hint =
      options.mode === 'local'
        ? `Zotero 7 Local API not detected at ${origin}. Enable Settings -> Advanced -> "Allow other applications on this computer to communicate with Zotero".`
        : `Could not reach Zotero Web API at ${origin}.`;
    throw new ZoteroProxyValidationError(
      `${hint} (${error instanceof Error ? error.message : String(error)})`,
      502,
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function handleZoteroProxyRequest(
  request: Request,
  options: {
    readonly allowlist: ZoteroOriginAllowlist;
    readonly connectionStore: ZoteroConnectionStore;
    readonly fetchImpl?: typeof fetch;
    readonly timeoutMs?: number;
  },
): Promise<Response> {
  let target: ReturnType<typeof parseZoteroProxyTarget>;
  try {
    target = parseZoteroProxyTarget(request.url);
  } catch (error) {
    const status = error instanceof ZoteroProxyValidationError ? error.statusCode : 400;
    return Response.json(
      { error: error instanceof Error ? error.message : 'Invalid proxy request.' },
      { status },
    );
  }

  const profile = options.connectionStore.get();
  if (!profile || !options.allowlist.isAllowed(target.targetOrigin)) {
    return Response.json(
      { error: 'Zotero origin is not authorized in active companion session.' },
      { status: 403 },
    );
  }

  if (target.targetOrigin !== profile.serverOrigin) {
    return Response.json(
      { error: 'Requested Zotero origin does not match active connection.' },
      { status: 403 },
    );
  }

  const reqCid = request.headers.get(ZOTERO_CONNECTION_ID_HEADER);
  if (reqCid !== profile.connectionId) {
    return Response.json(
      { error: 'Stale or missing Zotero connection ID.' },
      { status: 403 },
    );
  }

  if (!isAllowedZoteroRoute(profile.mode, profile.userId, request.method, target.apiPathname)) {
    return Response.json(
      { error: `Disallowed Zotero API route or method: ${request.method} ${target.apiPathname}` },
      { status: 403 },
    );
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  const isFileDownload =
    request.method.toUpperCase() === 'GET' && target.apiPathname.endsWith('/file');

  try {
    const headers = new Headers();
    headers.set('Zotero-API-Version', '3');
    if (profile.mode === 'web' && profile.apiKey) {
      headers.set('Zotero-API-Key', profile.apiKey);
    }
    const accept = request.headers.get('accept');
    if (accept) headers.set('accept', accept);
    const contentType = request.headers.get('content-type');
    if (contentType && (request.method === 'POST' || request.method === 'PATCH')) {
      headers.set('content-type', contentType);
    }
    const ifUnmod = request.headers.get('if-unmodified-since-version');
    if (ifUnmod && /^\d+$/u.test(ifUnmod.trim())) {
      headers.set('If-Unmodified-Since-Version', ifUnmod.trim());
    }

    const body =
      request.method === 'POST' || request.method === 'PATCH'
        ? await request.text()
        : undefined;

    let currentUrl = target.targetUrl.toString();
    let upstream = await fetchFn(currentUrl, {
      method: request.method.toUpperCase(),
      headers,
      body,
      redirect: 'manual',
      signal: controller.signal,
    });

    // Follow signed attachment file redirects (e.g. Zotero S3 presigned URLs) WITHOUT forwarding Zotero-API-Key!
    let hops = 0;
    while (
      isFileDownload &&
      REDIRECT_STATUSES.has(upstream.status) &&
      hops < MAX_FILE_REDIRECT_HOPS
    ) {
      const location = upstream.headers.get('location');
      if (!location) break;
      const nextUrl = new URL(location, currentUrl);
      const nextHost = nextUrl.hostname.toLowerCase();
      if (
        BLOCKED_METADATA_HOSTS.has(nextHost) ||
        (nextUrl.protocol !== 'https:' && !isLoopbackHostname(nextHost))
      ) {
        return Response.json(
          { error: 'Blocked unsafe attachment redirect target.' },
          { status: 403 },
        );
      }
      hops += 1;
      currentUrl = nextUrl.toString();
      upstream = await fetchFn(currentUrl, {
        method: 'GET',
        headers: { accept: '*/*' },
        redirect: 'manual',
        signal: controller.signal,
      });
    }

    const outHeaders = new Headers();
    upstream.headers.forEach((value, key) => {
      if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) {
        outHeaders.set(key, value);
      }
    });
    outHeaders.set('cache-control', 'no-store');

    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: outHeaders,
    });
  } catch (error) {
    return Response.json(
      {
        error: `Zotero upstream request failed: ${error instanceof Error ? error.message : String(error)}`,
      },
      { status: 502 },
    );
  } finally {
    clearTimeout(timeout);
  }
}
