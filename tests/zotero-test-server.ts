import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface StartedZoteroTestServer {
  readonly baseUrl: string;
  readonly port: number;
  readonly userId: string;
  readonly apiKey: string;
  readonly requestLog: Array<{
    readonly method: string;
    readonly url: string;
    readonly headers: Record<string, string | string[] | undefined>;
    readonly body?: string;
  }>;
  readonly getLibraryVersion: () => number;
  readonly close: () => Promise<void>;
}

/**
 * Generates an authentic minimal `%PDF-1.4` binary buffer containing literal text strings
 * so real `/items/<key>/file` PDF header validation & text extraction can be verified end-to-end.
 */
export function buildSamplePdfBytes(text = 'Time Clocks and the Ordering of Events in a Distributed System'): Buffer {
  const pdf = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj',
    `4 0 obj << /Length ${text.length + 20} >> stream`,
    `BT /F1 12 Tf (${text}) Tj ET`,
    'endstream endobj',
    '%%EOF',
  ].join('\n');
  return Buffer.from(pdf, 'latin1');
}

/**
 * Real in-process HTTP server implementing BOTH:
 * - Zotero 7 Desktop Local API (`/api/users/0/collections`, `/items`, `/items/:key/children`, `/items/:key/file`)
 * - Zotero Web API v3 (`/users/:userId/collections`, `/items`, `/items/:key/children`, `/items/:key/file`,
 *   `POST /users/:userId/items`, `PATCH /users/:userId/items/:key`, `Zotero-API-Version: 3`,
 *   `Zotero-API-Key`, `Last-Modified-Version`, and `If-Unmodified-Since-Version` 412 conflict check).
 */
export async function startIsolatedZoteroTestServer(options: {
  readonly userId?: string;
  readonly apiKey?: string;
  readonly enableCors?: boolean;
  readonly redirectPdfDownloads?: boolean;
} = {}): Promise<StartedZoteroTestServer> {
  const userId = options.userId ?? '424242';
  const apiKey = options.apiKey ?? 'zot_test_secret_api_key_987654321';
  let libraryVersion = 10;
  let nextKeySeq = 1;

  const collections = [
    {
      key: 'COL_DIST',
      version: 5,
      data: { key: 'COL_DIST', version: 5, name: 'Distributed Systems', parentCollection: false },
    },
    {
      key: 'COL_CONS',
      version: 6,
      data: { key: 'COL_CONS', version: 6, name: 'Consensus Protocols', parentCollection: 'COL_DIST' },
    },
  ];

  const topItems: Array<{
    key: string;
    version: number;
    data: Record<string, unknown>;
  }> = [
    {
      key: 'ITEM_LAMP',
      version: 8,
      data: {
        key: 'ITEM_LAMP',
        version: 8,
        itemType: 'journalArticle',
        title: 'Time, Clocks, and the Ordering of Events in a Distributed System',
        creators: [{ creatorType: 'author', firstName: 'Leslie', lastName: 'Lamport' }],
        date: '1978-07',
        publicationTitle: 'Communications of the ACM',
        volume: '21',
        issue: '7',
        pages: '558-565',
        DOI: '10.1145/359545.359563',
        abstractNote: 'Defines happened-before partial ordering and logical clocks.',
        collections: ['COL_DIST', 'COL_CONS'],
        tags: [{ tag: 'distributed-systems' }, { tag: 'clocks' }],
        dateAdded: '2026-01-10T09:00:00Z',
        dateModified: '2026-01-12T10:00:00Z',
      },
    },
    {
      key: 'ITEM_RAFT',
      version: 9,
      data: {
        key: 'ITEM_RAFT',
        version: 9,
        itemType: 'conferencePaper',
        title: 'In Search of an Understandable Consensus Algorithm',
        creators: [
          { creatorType: 'author', firstName: 'Diego', lastName: 'Ongaro' },
          { creatorType: 'author', firstName: 'John', lastName: 'Ousterhout' },
        ],
        date: '2014',
        proceedingsTitle: 'USENIX ATC',
        pages: '305-319',
        abstractNote: 'Presents the Raft consensus algorithm designed for understandability.',
        collections: ['COL_CONS'],
        tags: [{ tag: 'consensus' }],
        dateAdded: '2026-01-11T09:00:00Z',
        dateModified: '2026-01-13T10:00:00Z',
      },
    },
  ];

  const childrenByParent = new Map<
    string,
    Array<{ key: string; version: number; data: Record<string, unknown> }>
  >([
    [
      'ITEM_LAMP',
      [
        {
          key: 'NOTE_LAMP1',
          version: 8,
          data: {
            key: 'NOTE_LAMP1',
            version: 8,
            itemType: 'note',
            parentItem: 'ITEM_LAMP',
            note: '<p><strong>Key Insight</strong></p><p>Logical clocks establish a strict partial order across asynchronous nodes.</p>',
            tags: [{ tag: 'reading-note' }],
            dateAdded: '2026-01-10T11:00:00Z',
            dateModified: '2026-01-10T11:00:00Z',
          },
        },
        {
          key: 'ATT_LAMP_PDF',
          version: 8,
          data: {
            key: 'ATT_LAMP_PDF',
            version: 8,
            itemType: 'attachment',
            parentItem: 'ITEM_LAMP',
            linkMode: 'imported_file',
            title: 'Lamport 1978 PDF',
            filename: 'lamport-1978-time-clocks.pdf',
            contentType: 'application/pdf',
            md5: 'd41d8cd98f00b204e9800998ecf8427e',
          },
        },
        {
          key: 'ATT_LAMP_TXT',
          version: 8,
          data: {
            key: 'ATT_LAMP_TXT',
            version: 8,
            itemType: 'attachment',
            parentItem: 'ITEM_LAMP',
            linkMode: 'imported_file',
            title: 'Lamport Summary Text',
            filename: 'lamport-summary.txt',
            contentType: 'text/plain',
          },
        },
      ],
    ],
  ]);

  const filesByKey = new Map<string, { contentType: string; bytes: Buffer }>([
    [
      'ATT_LAMP_PDF',
      {
        contentType: 'application/pdf',
        bytes: buildSamplePdfBytes(
          'Time Clocks and the Ordering of Events in a Distributed System — Happened-Before Relation',
        ),
      },
    ],
    [
      'ATT_LAMP_TXT',
      {
        contentType: 'text/plain; charset=utf-8',
        bytes: Buffer.from(
          'Lamport logical clocks guarantee that if a -> b then C(a) < C(b).',
          'utf8',
        ),
      },
    ],
  ]);

  const requestLog: StartedZoteroTestServer['requestLog'] = [];

  const server = http.createServer((req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.url ?? '/';
    const corsHeaders: Record<string, string> = options.enableCors
      ? {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
          'access-control-allow-headers':
            'content-type, accept, zotero-api-version, zotero-api-key, if-unmodified-since-version, x-zotero-connection-id',
          'access-control-expose-headers': 'last-modified-version, content-type',
        }
      : {};

    if (method === 'OPTIONS' && options.enableCors) {
      res.writeHead(204, corsHeaders);
      res.end();
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const bodyText = chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : undefined;
      requestLog.push({
        method,
        url: rawUrl,
        headers: { ...req.headers },
        ...(bodyText ? { body: bodyText } : {}),
      });

      const parsed = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = parsed.pathname;

      // Signed redirect file target (simulates S3 download target — MUST NOT receive Zotero-API-Key)
      const signedMatch = /^\/signed-storage\/([^/]+)$/u.exec(pathname);
      if (method === 'GET' && signedMatch) {
        const file = filesByKey.get(signedMatch[1]!);
        if (!file) {
          res.writeHead(404, corsHeaders);
          res.end('Not found');
          return;
        }
        res.writeHead(200, {
          ...corsHeaders,
          'content-type': file.contentType,
        });
        res.end(file.bytes);
        return;
      }

      const isLocal = pathname.startsWith('/api/users/0/');
      const isWeb = pathname.startsWith(`/users/${userId}/`);
      if (!isLocal && !isWeb) {
        res.writeHead(404, { ...corsHeaders, 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unknown Zotero API prefix' }));
        return;
      }

      if (isWeb) {
        if (req.headers['zotero-api-version'] !== '3') {
          res.writeHead(400, { ...corsHeaders, 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Missing Zotero-API-Version: 3 header' }));
          return;
        }
        if (req.headers['zotero-api-key'] !== apiKey) {
          res.writeHead(403, { ...corsHeaders, 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid Zotero-API-Key' }));
          return;
        }
      }

      const tail = isLocal
        ? pathname.slice('/api/users/0'.length)
        : pathname.slice(`/users/${userId}`.length);

      const jsonHeaders = {
        ...corsHeaders,
        'content-type': 'application/json; charset=utf-8',
        'last-modified-version': String(libraryVersion),
      };

      if (method === 'GET' && (tail === '/collections' || tail === '/collections/')) {
        res.writeHead(200, jsonHeaders);
        res.end(JSON.stringify(collections));
        return;
      }

      if (method === 'GET' && (tail === '/items' || tail === '/items/' || tail === '/items/top')) {
        res.writeHead(200, jsonHeaders);
        res.end(JSON.stringify(topItems));
        return;
      }

      const childrenMatch = /^\/items\/([^/]+)\/children$/u.exec(tail);
      if (method === 'GET' && childrenMatch) {
        const list = childrenByParent.get(childrenMatch[1]!) ?? [];
        res.writeHead(200, jsonHeaders);
        res.end(JSON.stringify(list));
        return;
      }

      const fileMatch = /^\/items\/([^/]+)\/file$/u.exec(tail);
      if (method === 'GET' && fileMatch) {
        const key = fileMatch[1]!;
        const file = filesByKey.get(key);
        if (!file) {
          res.writeHead(404, jsonHeaders);
          res.end(JSON.stringify({ error: 'Attachment file not found' }));
          return;
        }
        if (options.redirectPdfDownloads && key === 'ATT_LAMP_PDF') {
          const addr = server.address() as AddressInfo;
          res.writeHead(302, {
            ...corsHeaders,
            location: `http://127.0.0.1:${addr.port}/signed-storage/${key}`,
          });
          res.end();
          return;
        }
        res.writeHead(200, {
          ...corsHeaders,
          'content-type': file.contentType,
          'last-modified-version': String(libraryVersion),
        });
        res.end(file.bytes);
        return;
      }

      // POST /users/:userId/items — create child note with If-Unmodified-Since-Version check
      if (isWeb && method === 'POST' && (tail === '/items' || tail === '/items/')) {
        const expected = req.headers['if-unmodified-since-version'];
        if (expected && Number.parseInt(String(expected), 10) !== libraryVersion) {
          res.writeHead(412, jsonHeaders);
          res.end(JSON.stringify({ error: 'Library version mismatch (412)' }));
          return;
        }
        const incoming = JSON.parse(bodyText ?? '[]') as Array<Record<string, unknown>>;
        const item = incoming[0];
        if (!item || typeof item !== 'object') {
          res.writeHead(400, jsonHeaders);
          res.end(JSON.stringify({ error: 'Expected array with at least one item' }));
          return;
        }
        libraryVersion += 1;
        const createdKey = `NOTE_NEW_${nextKeySeq++}`;
        const parentItem = typeof item.parentItem === 'string' ? item.parentItem : '';
        const record = {
          key: createdKey,
          version: libraryVersion,
          data: {
            ...item,
            key: createdKey,
            version: libraryVersion,
            dateAdded: new Date().toISOString(),
            dateModified: new Date().toISOString(),
          },
        };
        if (parentItem) {
          const existing = childrenByParent.get(parentItem) ?? [];
          existing.push(record);
          childrenByParent.set(parentItem, existing);
        }
        res.writeHead(200, {
          ...corsHeaders,
          'content-type': 'application/json; charset=utf-8',
          'last-modified-version': String(libraryVersion),
        });
        res.end(
          JSON.stringify({
            successful: { '0': record },
            success: { '0': createdKey },
            unchanged: {},
            failed: {},
          }),
        );
        return;
      }

      // PATCH /users/:userId/items/:key — update note/item with strict If-Unmodified-Since-Version guard
      const patchMatch = /^\/items\/([^/]+)$/u.exec(tail);
      if (isWeb && method === 'PATCH' && patchMatch) {
        const key = patchMatch[1]!;
        let target: { key: string; version: number; data: Record<string, unknown> } | undefined =
          topItems.find((i) => i.key === key);
        if (!target) {
          for (const list of childrenByParent.values()) {
            const found = list.find((c) => c.key === key);
            if (found) {
              target = found;
              break;
            }
          }
        }
        if (!target) {
          res.writeHead(404, jsonHeaders);
          res.end(JSON.stringify({ error: 'Item not found' }));
          return;
        }
        const expected = req.headers['if-unmodified-since-version'];
        if (!expected || Number.parseInt(String(expected), 10) !== target.version) {
          res.writeHead(412, jsonHeaders);
          res.end(JSON.stringify({ error: 'Item version conflict (412)' }));
          return;
        }
        const patch = JSON.parse(bodyText ?? '{}') as Record<string, unknown>;
        libraryVersion += 1;
        target.version = libraryVersion;
        target.data = { ...target.data, ...patch, version: libraryVersion };
        res.writeHead(204, {
          ...corsHeaders,
          'last-modified-version': String(libraryVersion),
        });
        res.end();
        return;
      }

      res.writeHead(404, jsonHeaders);
      res.end(JSON.stringify({ error: 'Route not found' }));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    userId,
    apiKey,
    requestLog,
    getLibraryVersion: () => libraryVersion,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
