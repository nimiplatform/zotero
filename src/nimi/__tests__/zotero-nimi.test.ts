import { describe, expect, it, vi } from 'vitest';
import type { NimiAppScope, NimiRequireRuntimeOptions } from '@nimiplatform/app-shell';
import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { createSeedLibrary } from '@/core/seed';
import {
  buildLiteratureReviewMessages,
  buildParseCitationMessages,
  createReferenceFromLibrarianDraft,
  extractFencedJson,
  parseLibrarianOutput,
} from '@/nimi/librarian';
import {
  dispatchZoteroReferencesOperation,
  requestZoteroIntegrationRuntime,
  resolveIntegrationProviderFromScope,
  serveZoteroReferencesIntegrationScope,
  ZOTERO_REFERENCES_EXPORT_BIBTEX_OP,
  ZOTERO_REFERENCES_INTEGRATION_ID,
  ZOTERO_REFERENCES_LIST_OP,
  ZOTERO_REFERENCES_OPERATIONS,
} from '@/nimi/references-provider';
import {
  SLOT_RESEARCH_LIBRARIAN,
  streamResearchLibrarianTurn,
  ZOTERO_AI_MAX_TOKENS,
} from '@/nimi/runtime';

describe('Zotero AI Research Librarian Prompting & JSON Extraction', () => {
  const seed = createSeedLibrary();

  it('grounds Literature Review prompts with inline (Author, Year) citations and uses maxTokens=2400', () => {
    expect(ZOTERO_AI_MAX_TOKENS).toBe(2400);
    const msgs = buildLiteratureReviewMessages(
      'Compare consensus and local-first models',
      'Distributed Systems',
      seed.items.slice(0, 4),
    );
    expect(msgs).toHaveLength(2);
    expect(msgs[0]?.role).toBe('system');
    expect(msgs[1]?.text).toContain('(Lamport, 1978)');
    expect(msgs[1]?.text).toContain('(Ongaro & Ousterhout, 2014)');
    expect(msgs[1]?.text).toContain('Distributed Systems');

    const parseMsgs = buildParseCitationMessages(
      'Brewer, E. (2012). CAP Twelve Years Later. Computer, 45(2), 23-29.',
      'Distributed Systems',
    );
    expect(parseMsgs).toHaveLength(2);
    expect(parseMsgs[1]?.text).toContain('CAP Twelve Years Later');
  });

  it('parses fenced JSON for both Literature Review memos and Structured References, recovering raw newlines', () => {
    const rawReview = [
      'Here is your grounded synthesis:',
      '```json',
      JSON.stringify({
        kind: 'literature-review',
        title: 'Literature Synthesis: Logical Time to Local-First CRDTs',
        summary:
          'Traces distributed consistency from logical clocks (Lamport, 1978) to CRDTs (Kleppmann et al., 2019).',
        synthesisMarkdown:
          '## Evolution of Ordering\n(Lamport, 1978) established causal partial order, while (Ongaro & Ousterhout, 2014) decomposed replicated logs.',
        citedKeys: ['lamport1978time', 'ongaro2014search', 'kleppmann2019localfirst'],
        researchGaps: [
          {
            gap: 'Hybrid Consensus-CRDT Authorization',
            rationale:
              'Unexplored boundary between Byzantine quorums (Castro & Liskov, 1999) and offline-first local merges.',
          },
        ],
        tags: ['#literature-review', 'consensus', 'local-first'],
      }),
      '```',
    ].join('\n');

    expect(extractFencedJson(rawReview)).toContain('Logical Time to Local-First CRDTs');
    const reviewParsed = parseLibrarianOutput(rawReview, 'literature-review');
    expect(reviewParsed.valid).toBe(true);
    expect(reviewParsed.draft?.kind).toBe('literature-review');
    expect(reviewParsed.draft?.tags).toEqual(['literature-review', 'consensus', 'local-first']);

    const memoRef = createReferenceFromLibrarianDraft(reviewParsed.draft!, {
      collectionIds: ['col-dist'],
    });
    expect(memoRef.notes).toHaveLength(1);
    expect(memoRef.notes[0]?.aiGenerated).toBe(true);
    expect(memoRef.annotations).toHaveLength(1);
    expect(memoRef.collectionIds).toEqual(['col-dist']);

    // Structured Reference mode with literal newline inside abstract string
    const rawRef =
      '```json\n{"kind":"reference","itemType":"journalArticle","title":"CAP Twelve Years Later","creators":[{"firstName":"Eric","lastName":"Brewer","role":"author"}],"year":2012,"venue":"Computer","volume":"45","issue":"2","pages":"23-29","doi":"10.1109/MC.2012.37","abstractNote":"Line 1\nLine 2","tags":["consensus"]}\n```';
    const refParsed = parseLibrarianOutput(rawRef, 'parse-citation');
    expect(refParsed.valid).toBe(true);
    expect(refParsed.draft?.kind).toBe('reference');
    if (refParsed.draft?.kind === 'reference') {
      expect(refParsed.draft.doi).toBe('10.1109/MC.2012.37');
      expect(refParsed.draft.abstractNote).toContain('Line 2');
    }

    const createdRef = createReferenceFromLibrarianDraft(refParsed.draft!);
    expect(createdRef.citeKey).toBe('brewer2012cap');
    expect(createdRef.itemType).toBe('journalArticle');

    // Invalid payloads fail cleanly
    expect(parseLibrarianOutput('Not JSON at all').valid).toBe(false);
    expect(parseLibrarianOutput('{"kind":"reference","title":""}').valid).toBe(false);
  });

  it('invokes requireNimiRuntime with research_librarian slot and maxTokens=2400', async () => {
    const streamTurn = vi.fn(async () => {
      async function* gen() {
        yield {
          type: 'delta',
          text: '{"kind":"reference","title":"Streamed Paper","year":2025}',
          sequence: '1',
          itemIndex: 0,
        };
        yield { type: 'completed', sequence: '2' };
      }
      return Object.assign(gen(), { cancel: vi.fn(async () => {}) });
    });

    const controller = new AbortController();
    const requireMock = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: controller.signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    }));

    const res = await streamResearchLibrarianTurn({
      feature: 'AI Research Librarian',
      messages: [{ role: 'user', text: 'Parse' }],
      requireRuntimeFn: requireMock,
    });

    expect(requireMock).toHaveBeenCalledWith({
      feature: 'AI Research Librarian',
      slotId: SLOT_RESEARCH_LIBRARIAN,
    });
    expect(streamTurn).toHaveBeenCalledWith(
      expect.objectContaining({
        selection: { slotId: SLOT_RESEARCH_LIBRARIAN },
        maxTokens: 2400,
      }),
    );
    expect(res.status).toBe('completed');
  });
});

describe('Zotero Cross-App Integration Provider (io.github.nimiplatform.zotero.references.v1)', () => {
  it('exposes references.list and references.export_bibtex with retryPolicy=none and supportsCancel=false', () => {
    expect(ZOTERO_REFERENCES_INTEGRATION_ID).toBe(
      'io.github.nimiplatform.zotero.references.v1',
    );
    expect(ZOTERO_REFERENCES_OPERATIONS.map((op) => op.name)).toEqual([
      ZOTERO_REFERENCES_LIST_OP,
      ZOTERO_REFERENCES_EXPORT_BIBTEX_OP,
    ]);
    for (const op of ZOTERO_REFERENCES_OPERATIONS) {
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
      expect(op.effect).toBe('read');
    }
  });

  it('omits `action` when calling requireNimiRuntime for integration', async () => {
    let captured: NimiRequireRuntimeOptions | undefined;
    const requireMock = vi.fn(async (opts?: NimiRequireRuntimeOptions) => {
      captured = opts;
      return {
        ok: false as const,
        reason: 'disconnected' as const,
        reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
        prompted: false,
      };
    });

    await requestZoteroIntegrationRuntime({
      feature: 'Zotero References Integration',
      silent: true,
      requireRuntimeFn: requireMock,
    });

    expect(captured).toEqual({
      feature: 'Zotero References Integration',
      silent: true,
    });
    expect('action' in (captured ?? {})).toBe(false);
  });

  it('dispatches references.list and references.export_bibtex and completes provider lifecycle via scope.client.integration', async () => {
    const library = createSeedLibrary();
    const store = { readLibrary: () => library };

    const listed = dispatchZoteroReferencesOperation(
      store,
      ZOTERO_REFERENCES_LIST_OP,
      JSON.stringify({ collectionId: 'col-climate' }),
    ) as { totalItems: number; references: { citeKey: string }[] };
    expect(listed.totalItems).toBe(12);
    expect(listed.references).toHaveLength(2);
    expect(listed.references.map((r) => r.citeKey)).toEqual([
      'way2022empirically',
      'rockstrom2009safe',
    ]);

    const exported = dispatchZoteroReferencesOperation(
      store,
      ZOTERO_REFERENCES_EXPORT_BIBTEX_OP,
      JSON.stringify({ citeKeys: ['lamport1978time'], style: 'apa' }),
    ) as { count: number; bibtex: string; formatted: string; citeKeys: string[] };
    expect(exported.count).toBe(1);
    expect(exported.citeKeys).toEqual(['lamport1978time']);
    expect(exported.bibtex).toContain('@article{lamport1978time,');
    expect(exported.formatted).toContain('Lamport, L. (1978).');

    // Full scope lifecycle using direct scope.client.integration
    const controller = new AbortController();
    const completedCalls: { callId: string; resultJson: string; errorCode: string }[] = [];
    let pollCount = 0;

    const mockProvider: NimiAppIntegrationProvider = {
      registerProvider: vi.fn(async () => ({
        targetRef: 'target-zot-1',
        integrationId: ZOTERO_REFERENCES_INTEGRATION_ID,
        displayName: 'Zotero',
      })) as unknown as NimiAppIntegrationProvider['registerProvider'],
      unregisterProvider: vi.fn(async () => ({})) as unknown as NimiAppIntegrationProvider['unregisterProvider'],
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call-zot-1',
                targetRef: 'target-zot-1',
                operation: ZOTERO_REFERENCES_EXPORT_BIBTEX_OP,
                inputJson: JSON.stringify({ collectionId: 'col-mypubs' }),
              },
            ],
          };
        }
        controller.abort();
        return { calls: [] };
      }) as unknown as NimiAppIntegrationProvider['pollProvider'],
      completeProvider: vi.fn(async (input) => {
        completedCalls.push(input);
        return {};
      }) as unknown as NimiAppIntegrationProvider['completeProvider'],
    };

    const scope = {
      signal: controller.signal,
      client: { integration: mockProvider },
    } as unknown as NimiAppScope;

    expect(resolveIntegrationProviderFromScope(scope)).toBe(mockProvider);

    await serveZoteroReferencesIntegrationScope(mockProvider, store, controller.signal);

    expect(mockProvider.registerProvider).toHaveBeenCalledTimes(1);
    expect(completedCalls).toHaveLength(1);
    expect(completedCalls[0]?.errorCode).toBe('');
    const payload = JSON.parse(completedCalls[0]!.resultJson) as {
      count: number;
      bibtex: string;
    };
    expect(payload.count).toBe(2);
    expect(payload.bibtex).toContain('kleppmann2019localfirst');
    expect(mockProvider.unregisterProvider).toHaveBeenCalledWith({
      targetRef: 'target-zot-1',
    });
  });
});
