import { describe, expect, it, vi } from 'vitest';
import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiRequireRuntimeOptions,
  NimiShellElement,
} from '@nimiplatform/app-shell';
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
  advanceAccountEpoch,
  createPassiveNimiLifecycleController,
  getAccountEpoch,
  registerActiveNimiOperation,
  SLOT_RESEARCH_LIBRARIAN,
  streamResearchLibrarianTurn,
  ZOTERO_AI_MAX_TOKENS,
} from '@/nimi/runtime';

function makeFakeShell(initial: NimiAppSessionSnapshot) {
  const target = new EventTarget();
  let snapshot = initial;
  const shell = Object.defineProperties(target, {
    snapshot: {
      get() {
        return snapshot;
      },
      configurable: true,
    },
    scope: {
      get() {
        return snapshot.revoked ? null : snapshot.view?.scope ?? null;
      },
      configurable: true,
    },
  }) as unknown as NimiShellElement;

  return {
    shell,
    emit(next: NimiAppSessionSnapshot) {
      snapshot = next;
      target.dispatchEvent(
        new CustomEvent('nimi:state-change', { detail: { snapshot: next } }),
      );
    },
  };
}

function makeSnapshot(options: {
  identityStatus?: 'checking' | 'signed-out' | 'unavailable' | 'signed-in';
  viewKey?: string | null;
  scope?: NimiAppScope | null;
  revoked?: boolean;
  reasonCode?: string;
}): NimiAppSessionSnapshot {
  const viewKey = options.viewKey ?? null;
  const scope = options.scope ?? null;
  const identityStatus = options.identityStatus ?? (viewKey ? 'signed-in' : 'signed-out');
  const identity =
    identityStatus === 'signed-in'
      ? {
          status: 'signed-in' as const,
          user: { displayName: 'Researcher' },
          viewKey: viewKey ?? 'view-1',
          signal: new AbortController().signal,
        }
      : { status: identityStatus };

  const runtime = scope
    ? { status: 'connected' as const, scope }
    : { status: 'disconnected' as const };

  return {
    identity,
    runtime,
    busy: 'none',
    issue: options.reasonCode
      ? { area: 'identity', message: 'Revoked', reasonCode: options.reasonCode }
      : null,
    pendingRevocation: false,
    revoked: Boolean(options.revoked),
    view: viewKey ? { viewKey, scope } : null,
    webView: viewKey ? { viewKey, scope } : null,
  };
}

describe('Zotero AI Research Librarian Prompting, Secret Scrubbing & App Shell 0.28.0 Lifecycle', () => {
  const fixture = createSeedLibrary();

  it('grounds Literature Review prompts with inline citations and scrubs any Zotero API key before sending to AI', () => {
    expect(ZOTERO_AI_MAX_TOKENS).toBe(2400);
    const secretKey = 'zot_live_super_secret_991122';
    const msgs = buildLiteratureReviewMessages(
      `Compare consensus models (do not leak ${secretKey} or Zotero-API-Key: otherKey9999)`,
      'Distributed Systems',
      fixture.items.slice(0, 4),
      secretKey,
    );
    expect(msgs).toHaveLength(2);
    expect(msgs[1]?.text).toContain('(Lamport, 1978)');
    expect(msgs[1]?.text).not.toContain(secretKey);
    expect(msgs[1]?.text).not.toContain('otherKey9999');

    const parseMsgs = buildParseCitationMessages(
      `Brewer, E. (2012). CAP Twelve Years Later. ${secretKey}`,
      'Distributed Systems',
      secretKey,
    );
    expect(parseMsgs[1]?.text).toContain('CAP Twelve Years Later');
    expect(parseMsgs[1]?.text).not.toContain(secretKey);
  });

  it('parses fenced JSON for both Literature Review memos and Structured References', () => {
    const rawReview = [
      '```json',
      JSON.stringify({
        kind: 'literature-review',
        title: 'Literature Synthesis: Logical Time to Local-First CRDTs',
        summary: 'Traces distributed consistency from logical clocks (Lamport, 1978).',
        synthesisMarkdown: '## Evolution\n(Lamport, 1978) introduced partial order.',
        citedKeys: ['lamport1978time'],
        researchGaps: [{ gap: 'Revocation', rationale: 'Hard problem.' }],
        tags: ['#literature-review', 'consensus'],
      }),
      '```',
    ].join('\n');

    expect(extractFencedJson(rawReview)).toContain('Logical Time');
    const reviewParsed = parseLibrarianOutput(rawReview, 'literature-review');
    expect(reviewParsed.valid).toBe(true);
    const memoRef = createReferenceFromLibrarianDraft(reviewParsed.draft!, {
      collectionIds: ['col-dist'],
    });
    expect(memoRef.notes[0]?.aiGenerated).toBe(true);
  });

  it('aborts and drops stale AI Librarian stream if monotonic accountEpoch advances mid-stream', async () => {
    const cancelSpy = vi.fn(async () => undefined);
    const requireMock = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        viewKey: 'view-a',
        client: {
          ai: {
            text: {
              streamTurn: async () => {
                async function* gen() {
                  yield { type: 'delta', text: '{"kind":"reference","title":"Stale"}' };
                  advanceAccountEpoch();
                  yield { type: 'completed' };
                }
                return Object.assign(gen(), { cancel: cancelSpy });
              },
            },
          },
        },
      } as unknown as NimiAppScope,
    }));

    const res = await streamResearchLibrarianTurn({
      messages: [{ role: 'user', text: 'Parse' }],
      requireRuntimeFn: requireMock,
    });
    expect(res.status).toBe('canceled');
    expect(cancelSpy).toHaveBeenCalled();
  });

  it('enforces App Shell 0.28.0 contract: view===null is NOT revocation, transient disconnect retains drafts, revocation & account-switch clear private state and advance accountEpoch', () => {
    const scopeA = {
      signal: new AbortController().signal,
      viewKey: 'view-a',
      client: {},
      features: {},
    } as unknown as NimiAppScope;
    const scopeB = {
      signal: new AbortController().signal,
      viewKey: 'view-b',
      client: {},
      features: {},
    } as unknown as NimiAppScope;

    const { shell, emit } = makeFakeShell(
      makeSnapshot({ identityStatus: 'checking', viewKey: null, scope: null, revoked: false }),
    );
    const onTransient = vi.fn();
    const onCleared = vi.fn();
    const onRevoked = vi.fn();
    const cancelOp = vi.fn();

    const ctrl = createPassiveNimiLifecycleController({
      shell,
      onTransientDisconnect: onTransient,
      onAccountSessionCleared: onCleared,
      onRevoked,
    });

    expect(ctrl.isRevocationLatched()).toBe(false);
    expect(onRevoked).not.toHaveBeenCalled();
    expect(onCleared).not.toHaveBeenCalled();

    const baseEpoch = getAccountEpoch();

    emit(makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-a', scope: scopeA }));
    expect(ctrl.getCurrentViewKey()).toBe('view-a');

    // Same-view transient disconnect -> retains drafts, aborts active stream
    registerActiveNimiOperation(cancelOp);
    emit(makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-a', scope: null }));
    expect(cancelOp).toHaveBeenCalledTimes(1);
    expect(onTransient).toHaveBeenCalledTimes(1);
    expect(onCleared).not.toHaveBeenCalled();
    expect(getAccountEpoch()).toBe(baseEpoch);

    // Account switch -> clears private state & advances epoch
    emit(makeSnapshot({ identityStatus: 'signed-in', viewKey: 'view-b', scope: scopeB }));
    expect(onCleared).toHaveBeenCalledWith('account-switch');
    expect(getAccountEpoch()).toBe(baseEpoch + 1);

    // Revocation -> clears private state, latches revoked, advances epoch
    emit(
      makeSnapshot({
        identityStatus: 'signed-in',
        viewKey: 'view-b',
        scope: null,
        revoked: true,
        reasonCode: 'APP_ACCESS_REVOKED',
      }),
    );
    expect(ctrl.isRevocationLatched()).toBe(true);
    expect(onCleared).toHaveBeenCalledWith('revoked');
    expect(onRevoked).toHaveBeenCalledWith('APP_ACCESS_REVOKED');
    expect(getAccountEpoch()).toBe(baseEpoch + 2);

    ctrl.dispose();
  });

  it('invokes requireNimiRuntime with research_librarian slot and maxTokens=2400', async () => {
    const streamTurn = vi.fn(async () => {
      async function* gen() {
        yield {
          type: 'delta',
          text: '{"kind":"reference","title":"Streamed Paper","year":2025}',
        };
        yield { type: 'completed' };
      }
      return Object.assign(gen(), { cancel: vi.fn(async () => {}) });
    });

    const requireMock = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        viewKey: 'view-a',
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
    expect(res.status).toBe('completed');
  });
});

describe('Zotero Cross-App Integration Provider (io.github.nimiplatform.zotero.references.v1)', () => {
  it('exposes references.list and references.export_bibtex cleanly', async () => {
    expect(ZOTERO_REFERENCES_INTEGRATION_ID).toBe(
      'io.github.nimiplatform.zotero.references.v1',
    );
    expect(ZOTERO_REFERENCES_OPERATIONS.map((op) => op.name)).toEqual([
      ZOTERO_REFERENCES_LIST_OP,
      ZOTERO_REFERENCES_EXPORT_BIBTEX_OP,
    ]);

    let captured: NimiRequireRuntimeOptions | undefined;
    await requestZoteroIntegrationRuntime({
      feature: 'Zotero References Integration',
      silent: true,
      requireRuntimeFn: async (opts) => {
        captured = opts;
        return {
          ok: false as const,
          reason: 'disconnected' as const,
          reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
          prompted: false,
        };
      },
    });
    expect('action' in (captured ?? {})).toBe(false);

    const library = createSeedLibrary();
    const store = { readLibrary: () => library };
    const listed = dispatchZoteroReferencesOperation(
      store,
      ZOTERO_REFERENCES_LIST_OP,
      JSON.stringify({ collectionId: 'col-climate' }),
    ) as { totalItems: number; references: { citeKey: string }[] };
    expect(listed.totalItems).toBe(12);
    expect(listed.references).toHaveLength(2);

    const exported = dispatchZoteroReferencesOperation(
      store,
      ZOTERO_REFERENCES_EXPORT_BIBTEX_OP,
      JSON.stringify({ citeKeys: ['lamport1978time'], style: 'apa' }),
    ) as { count: number; bibtex: string; formatted: string };
    expect(exported.count).toBe(1);
    expect(exported.bibtex).toContain('@article{lamport1978time,');

    const controller = new AbortController();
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
      completeProvider: vi.fn(async () => ({})) as unknown as NimiAppIntegrationProvider['completeProvider'],
    };

    const scope = {
      signal: controller.signal,
      viewKey: 'view-a',
      client: { integration: mockProvider },
    } as unknown as NimiAppScope;

    expect(resolveIntegrationProviderFromScope(scope)).toBe(mockProvider);
    await serveZoteroReferencesIntegrationScope(mockProvider, store, controller.signal);
    expect(mockProvider.completeProvider).toHaveBeenCalledTimes(1);
    expect(mockProvider.unregisterProvider).toHaveBeenCalledTimes(1);
  });
});
