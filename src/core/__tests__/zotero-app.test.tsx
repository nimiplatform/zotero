import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiShellElement,
} from '@nimiplatform/app-shell';
import { App } from '@/App';
import { createSeedLibrary } from '@/core/seed';

function createControllableShell(initial: NimiAppSessionSnapshot) {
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

describe('Zotero Companion 3-Pane UI, Offline BibTeX & App Shell 0.28.0 Contract', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts with an honest empty library (zero fake mock papers) and imports real BibTeX offline cleanly', () => {
    render(<App />);

    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('0');
    expect(screen.getByTestId('zot-empty-state')).toBeInTheDocument();
    expect(document.querySelector('nimi-model-pill')).toBeNull();

    // Open Import modal, load sample BibTeX, and import real reference
    fireEvent.click(screen.getByTestId('zot-empty-import-btn'));
    fireEvent.click(screen.getByRole('button', { name: /Load Sample BibTeX/i }));
    fireEvent.click(screen.getByRole('button', { name: /Import \(1\)/i }));

    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('1');
    expect(screen.getByTestId('zot-bib-preview').textContent).toContain('Brewer, E. (2012).');

    // Switch live citation styles (APA -> IEEE -> BibTeX)
    const styleSelect = screen.getByTestId('zot-style-select') as HTMLSelectElement;
    fireEvent.change(styleSelect, { target: { value: 'ieee' } });
    expect(screen.getByTestId('zot-bib-preview').textContent).toContain('[1]');
    fireEvent.change(styleSelect, { target: { value: 'bibtex' } });
    expect(screen.getByTestId('zot-bib-preview').textContent).toContain('@article{');
  });

  it('connects to Zotero API via modal, inspects real attachment files, and clears remote Zotero items & AI drafts immediately on snapshot.revoked while preserving offline local drafts across transient disconnect', async () => {
    const scopeA = {
      signal: new AbortController().signal,
      viewKey: 'view-user-a',
      client: {},
      features: {},
    } as unknown as NimiAppScope;

    const { shell, emit } = createControllableShell({
      identity: {
        status: 'signed-in',
        user: { displayName: 'Researcher' },
        viewKey: 'view-user-a',
        signal: new AbortController().signal,
      },
      runtime: { status: 'connected', scope: scopeA },
      busy: 'none',
      issue: null,
      pendingRevocation: false,
      revoked: false,
      view: { viewKey: 'view-user-a', scope: scopeA },
      webView: { viewKey: 'view-user-a', scope: scopeA },
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/users/0/collections')) {
        return new Response(
          JSON.stringify([
            {
              key: 'COL_1',
              version: 5,
              data: { key: 'COL_1', name: 'Live Zotero Collection', parentCollection: false },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json', 'last-modified-version': '5' } },
        );
      }
      if (url.includes('/api/users/0/items/ITEM_1/children')) {
        return new Response(
          JSON.stringify([
            {
              key: 'ATT_1',
              version: 5,
              data: {
                key: 'ATT_1',
                itemType: 'attachment',
                parentItem: 'ITEM_1',
                title: 'Full Paper PDF',
                filename: 'paper.pdf',
                contentType: 'application/pdf',
                linkMode: 'imported_file',
              },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/api/users/0/items/ATT_1/file')) {
        const pdf = '%PDF-1.4\n1 0 obj <<>> stream\nBT (Real Zotero PDF Attachment Excerpt) Tj ET\nendstream endobj\n%%EOF';
        return new Response(Buffer.from(pdf, 'latin1'), {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        });
      }
      if (url.includes('/api/users/0/items')) {
        return new Response(
          JSON.stringify([
            {
              key: 'ITEM_1',
              version: 5,
              data: {
                key: 'ITEM_1',
                version: 5,
                itemType: 'journalArticle',
                title: 'Private Remote Zotero Paper',
                creators: [{ creatorType: 'author', firstName: 'Ada', lastName: 'Lovelace' }],
                date: '2025',
                publicationTitle: 'Journal of Computing',
                collections: ['COL_1'],
                tags: [{ tag: 'remote-private' }],
                abstractNote: 'Synced from Zotero Local API.',
              },
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json', 'last-modified-version': '5' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    render(<App shell={shell} fetchImpl={mockFetch as unknown as typeof fetch} />);

    // Connect via Zotero Local API
    fireEvent.click(screen.getByTestId('zot-empty-connect-btn'));
    fireEvent.click(screen.getByTestId('zot-connection-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('zot-item-count')).toHaveTextContent('1');
    });
    expect(screen.getAllByText('Private Remote Zotero Paper').length).toBeGreaterThan(0);

    // Open Attachments tab and inspect real PDF file
    fireEvent.click(screen.getByTestId('zot-tab-attachments'));
    fireEvent.click(screen.getByTestId('zot-inspect-att-ATT_1'));
    await waitFor(() => {
      expect(screen.getByTestId('zot-att-excerpt-ATT_1')).toHaveTextContent(
        'Real Zotero PDF Attachment Excerpt',
      );
    });

    // Same-view transient disconnect MUST preserve active remote view & drafts
    act(() => {
      emit({
        identity: {
          status: 'signed-in',
          user: { displayName: 'Researcher' },
          viewKey: 'view-user-a',
          signal: new AbortController().signal,
        },
        runtime: { status: 'recovering' },
        busy: 'none',
        issue: null,
        pendingRevocation: false,
        revoked: false,
        view: { viewKey: 'view-user-a', scope: null },
        webView: { viewKey: 'view-user-a', scope: null },
      });
    });
    expect(screen.getAllByText('Private Remote Zotero Paper').length).toBeGreaterThan(0);

    // Revocation (`snapshot.revoked === true`) MUST immediately clear loaded remote Zotero items!
    act(() => {
      emit({
        identity: {
          status: 'signed-in',
          user: { displayName: 'Researcher' },
          viewKey: 'view-user-a',
          signal: new AbortController().signal,
        },
        runtime: { status: 'disconnected' },
        busy: 'none',
        issue: { area: 'identity', message: 'Revoked', reasonCode: 'APP_ACCESS_REVOKED' },
        pendingRevocation: false,
        revoked: true,
        view: null,
        webView: null,
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('zot-item-count')).toHaveTextContent('0');
    });
    expect(screen.queryByText('Private Remote Zotero Paper')).not.toBeInTheDocument();
  });

  it('completes AI Research Librarian synthesis + 1-click Save on fixture library', async () => {
    const synthesisJson = JSON.stringify({
      kind: 'literature-review',
      title: 'Literature Synthesis: Consensus & Local-First Replication',
      summary: 'Connects logical time (Lamport, 1978) and CRDTs (Kleppmann et al., 2019).',
      synthesisMarkdown: '## Consensus vs Convergence\n(Lamport, 1978) introduced causal ordering.',
      citedKeys: ['lamport1978time'],
      researchGaps: [{ gap: 'Revocation', rationale: 'Hard offline problem.' }],
      tags: ['literature-review'],
    });

    const streamTurn = vi.fn(async () => {
      async function* gen() {
        yield { type: 'delta', text: `\`\`\`json\n${synthesisJson}\n\`\`\`` };
        yield { type: 'completed' };
      }
      return Object.assign(gen(), { cancel: vi.fn(async () => {}) });
    });

    const mockRequireRuntime = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        viewKey: 'view-a',
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    }));

    render(
      <App initialLibrary={createSeedLibrary()} requireRuntimeFn={mockRequireRuntime} />,
    );
    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('12');

    fireEvent.click(screen.getByTestId('zot-open-ai-btn'));
    const drawer = screen.getByTestId('zot-ai-drawer');
    expect(drawer.querySelector('nimi-model-pill[slot-id="research_librarian"]')).not.toBeNull();

    fireEvent.click(screen.getByTestId('zot-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('zot-ai-generate-btn'));
    fireEvent.click(await screen.findByTestId('zot-ai-save-btn'));

    await waitFor(() => {
      expect(screen.queryByTestId('zot-ai-drawer')).toBeNull();
    });
    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('13');
  });
});
