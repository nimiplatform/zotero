// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  encodeZoteroProxyBaseUrl,
  handleZoteroProxyRequest,
  validateZoteroBaseUrl,
  verifyZoteroConnection,
  ZOTERO_CONNECTION_ID_HEADER,
  ZoteroConnectionStore,
  ZoteroOriginAllowlist,
  type ZoteroSecretCipher,
} from '../src-electron/zotero-proxy';
import {
  importReferencesAuto,
  serializeBibTeX,
  serializeCSLJson,
} from '../src/core/bibtex';
import {
  createZoteroChildNote,
  establishZoteroEndpoint,
  fetchZoteroAttachmentFile,
  patchZoteroItem,
  scrubZoteroSecrets,
  syncZoteroLibrary,
  ZoteroVersionConflictError,
} from '../src/core/zotero-api';
import {
  startIsolatedZoteroTestServer,
  type StartedZoteroTestServer,
} from './zotero-test-server';

describe('Real Zotero Local API + Web API v3 Protocol, Attachments, Concurrency & safeStorage Proxy', () => {
  let server: StartedZoteroTestServer | null = null;
  let tempDir: string | null = null;

  afterEach(async () => {
    if (server) {
      await server.close();
      server = null;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it('connects to Zotero 7 Local API (/api/users/0/*), hydrates collections/items/children, inspects PDF & text attachments, and round-trips BibTeX/CSL-JSON', async () => {
    server = await startIsolatedZoteroTestServer();

    const { endpoint, libraryVersion } = await establishZoteroEndpoint({
      mode: 'local',
      baseUrl: server.baseUrl,
    });
    expect(libraryVersion).toBe(10);

    const synced = await syncZoteroLibrary(endpoint);
    expect(synced.collections.map((c) => c.name)).toEqual([
      'Distributed Systems',
      'Consensus Protocols',
    ]);
    expect(synced.collections[1]?.parentId).toBe('COL_DIST');
    expect(synced.items).toHaveLength(2);

    const lamport = synced.items.find((i) => i.zoteroKey === 'ITEM_LAMP');
    expect(lamport).toBeDefined();
    expect(lamport?.doi).toBe('10.1145/359545.359563');
    expect(lamport?.notes).toHaveLength(1);
    expect(lamport?.notes[0]?.content).toContain('strict partial order');
    expect(lamport?.attachments).toHaveLength(2);

    // Inspect authentic PDF attachment via GET /api/users/0/items/ATT_LAMP_PDF/file
    const pdfAtt = lamport!.attachments!.find((a) => a.zoteroKey === 'ATT_LAMP_PDF')!;
    const inspectedPdf = await fetchZoteroAttachmentFile(endpoint, pdfAtt);
    expect(inspectedPdf.pdfHeaderValid).toBe(true);
    expect(inspectedPdf.pdfVersion).toBe('1.4');
    expect(inspectedPdf.contentType).toBe('application/pdf');
    expect(inspectedPdf.textExcerpt).toContain('Happened-Before Relation');

    // Inspect plain-text attachment via GET /api/users/0/items/ATT_LAMP_TXT/file
    const txtAtt = lamport!.attachments!.find((a) => a.zoteroKey === 'ATT_LAMP_TXT')!;
    const inspectedTxt = await fetchZoteroAttachmentFile(endpoint, txtAtt);
    expect(inspectedTxt.pdfHeaderValid).toBe(false);
    expect(inspectedTxt.textExcerpt).toContain('C(a) < C(b)');

    // Round-trip BibTeX & CSL-JSON export -> re-import
    const bibtex = serializeBibTeX(synced.items);
    expect(bibtex).toContain('10.1145/359545.359563');
    const reBib = importReferencesAuto(bibtex);
    expect(reBib.items).toHaveLength(2);
    expect(reBib.items[0]?.title).toContain('Ordering of Events');

    const cslJson = serializeCSLJson(synced.items);
    const reCsl = importReferencesAuto(cslJson);
    expect(reCsl.items).toHaveLength(2);
    expect(reCsl.items[1]?.title).toContain('Understandable Consensus');

    // Local API is strictly read-only for writes
    await expect(
      createZoteroChildNote(endpoint, {
        parentItemKey: 'ITEM_LAMP',
        title: 'Local Write',
        content: 'Should fail',
      }),
    ).rejects.toThrow(/read-only/i);
  });

  it('connects to Zotero Web API v3 with Zotero-API-Version: 3 & Zotero-API-Key, creates/updates notes, and enforces If-Unmodified-Since-Version 412 conflict guard', async () => {
    server = await startIsolatedZoteroTestServer();

    // Wrong API key fails closed with 403
    await expect(
      establishZoteroEndpoint({
        mode: 'web',
        baseUrl: server.baseUrl,
        userId: server.userId,
        apiKey: 'wrong_key_1234',
      }),
    ).rejects.toThrow(/401\/403/);

    const { endpoint } = await establishZoteroEndpoint({
      mode: 'web',
      baseUrl: server.baseUrl,
      userId: server.userId,
      apiKey: server.apiKey,
    });

    const synced = await syncZoteroLibrary(endpoint);
    expect(synced.libraryVersion).toBe(10);

    // Create child note with matching If-Unmodified-Since-Version succeeds (v10 -> v11)
    const created = await createZoteroChildNote(endpoint, {
      parentItemKey: 'ITEM_LAMP',
      title: 'Synthesis Follow-up',
      content: 'Compare logical clocks against vector clocks.',
      expectedLibraryVersion: synced.libraryVersion,
    });
    expect(created.note.zoteroKey).toBe('NOTE_NEW_1');
    expect(created.libraryVersion).toBe(11);

    // Creating another note with stale If-Unmodified-Since-Version (10 vs 11) throws 412 ZoteroVersionConflictError!
    await expect(
      createZoteroChildNote(endpoint, {
        parentItemKey: 'ITEM_LAMP',
        title: 'Stale Write',
        content: 'Must trigger 412 conflict',
        expectedLibraryVersion: 10,
      }),
    ).rejects.toBeInstanceOf(ZoteroVersionConflictError);

    // PATCH existing note with stale version (7 vs 8) throws 412 ZoteroVersionConflictError
    await expect(
      patchZoteroItem(endpoint, {
        itemKey: 'NOTE_LAMP1',
        expectedVersion: 7,
        patch: { note: '<p>Stale update</p>' },
      }),
    ).rejects.toBeInstanceOf(ZoteroVersionConflictError);

    // PATCH with exact current version (8) succeeds and bumps version to 12
    const patched = await patchZoteroItem(endpoint, {
      itemKey: 'NOTE_LAMP1',
      expectedVersion: 8,
      patch: { note: '<p>Updated concurrency-safe note</p>' },
    });
    expect(patched.nextVersion).toBe(12);
  });

  it('encrypts Zotero-API-Key via safeStorage, proxies S3-style /file redirects WITHOUT leaking API key, and scrubs secrets cleanly', async () => {
    server = await startIsolatedZoteroTestServer({ redirectPdfDownloads: true });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'zotero-proxy-test-'));

    const fakeCipher: ZoteroSecretCipher = {
      isAvailable: () => true,
      encrypt: (plain) => Buffer.from(`ENC:${plain}`, 'utf8').toString('base64'),
      decrypt: (b64) => {
        const decoded = Buffer.from(b64, 'base64').toString('utf8');
        if (!decoded.startsWith('ENC:')) throw new Error('bad ciphertext');
        return decoded.slice(4);
      },
    };

    const connPath = path.join(tempDir, 'connection.json');
    const allowlist = new ZoteroOriginAllowlist(path.join(tempDir, 'allowlist.json'));
    const store = new ZoteroConnectionStore(connPath, allowlist, fakeCipher);

    const verified = await verifyZoteroConnection({
      mode: 'web',
      baseUrl: server.baseUrl,
      userId: server.userId,
      apiKey: server.apiKey,
    });
    const saved = await store.save({
      mode: 'web',
      baseUrl: verified.baseUrl,
      userId: verified.userId,
      apiKey: server.apiKey,
      libraryVersion: verified.libraryVersion,
    });

    // Disk file NEVER stores plaintext API key!
    const diskRaw = await readFile(connPath, 'utf8');
    expect(diskRaw).not.toContain(server.apiKey);
    expect(diskRaw).toContain('encryptedApiKey');

    // Public profile exposed to renderer NEVER includes apiKey
    const pub = store.getPublicProfile();
    expect(pub?.hasApiKey).toBe(true);
    expect(JSON.stringify(pub)).not.toContain(server.apiKey);

    // Proxy follows 302 redirect for /items/ATT_LAMP_PDF/file WITHOUT forwarding Zotero-API-Key to /signed-storage!
    const proxyBase = encodeZoteroProxyBaseUrl(verified.serverOrigin, 'https://zotero.invalid');
    const fileRes = await handleZoteroProxyRequest(
      new Request(`${proxyBase}/users/${server.userId}/items/ATT_LAMP_PDF/file`, {
        method: 'GET',
        headers: { [ZOTERO_CONNECTION_ID_HEADER]: saved.connectionId },
      }),
      { allowlist, connectionStore: store },
    );
    expect(fileRes.status).toBe(200);
    const pdfBytes = new Uint8Array(await fileRes.arrayBuffer());
    expect(new TextDecoder('latin1').decode(pdfBytes)).toContain('%PDF-1.4');

    const signedReq = server.requestLog.find((r) => r.url.startsWith('/signed-storage/'));
    expect(signedReq).toBeDefined();
    expect(signedReq?.headers['zotero-api-key']).toBeUndefined();

    // URL validation rejects metadata IPs and non-loopback local URLs
    expect(() => validateZoteroBaseUrl('http://169.254.169.254', 'web')).toThrow(/Blocked/i);
    expect(() => validateZoteroBaseUrl('http://192.168.1.9:23119', 'local')).toThrow(/loopback/i);
    expect(() => validateZoteroBaseUrl('http://evil.example.com', 'web')).toThrow(/api\.zotero\.org/i);

    // Secret scrubber removes raw API key & credential headers
    const scrubbed = scrubZoteroSecrets(
      `Failed with key ${server.apiKey} and Zotero-API-Key: anotherSecretKey123`,
      server.apiKey,
    );
    expect(scrubbed).not.toContain(server.apiKey);
    expect(scrubbed).not.toContain('anotherSecretKey123');

    // Clear removes credentials & allowlist immediately
    await store.clear();
    expect(store.get()).toBeNull();
    expect(allowlist.isAllowed(verified.serverOrigin)).toBe(false);
  });

  it('keeps API key strictly in session-only memory and writes zero plaintext when safeStorage is unavailable', async () => {
    server = await startIsolatedZoteroTestServer();
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'zotero-noenc-test-'));

    const unavailableCipher: ZoteroSecretCipher = {
      isAvailable: () => false,
      encrypt: () => {
        throw new Error('unavailable');
      },
      decrypt: () => {
        throw new Error('unavailable');
      },
    };

    const connPath = path.join(tempDir, 'connection.json');
    const allowlist = new ZoteroOriginAllowlist(path.join(tempDir, 'allowlist.json'));
    const store = new ZoteroConnectionStore(connPath, allowlist, unavailableCipher);

    const saved = await store.save({
      mode: 'web',
      baseUrl: server.baseUrl,
      userId: server.userId,
      apiKey: server.apiKey,
      libraryVersion: 10,
    });
    expect(saved.sessionOnly).toBe(true);

    const diskRaw = await readFile(connPath, 'utf8');
    expect(diskRaw).not.toContain(server.apiKey);
    expect(diskRaw).not.toContain('encryptedApiKey');

    // Fresh restart cannot auto-restore key because none was written to disk
    const reloadedStore = new ZoteroConnectionStore(connPath, allowlist, unavailableCipher);
    expect(await reloadedStore.load()).toBeNull();
  });
});
