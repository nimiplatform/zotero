import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiAppScope } from '@nimiplatform/app-shell';
import { App } from '@/App';

function mountFakeNimiShell(): HTMLElement {
  const existing = document.querySelector('nimi-shell');
  if (existing) existing.remove();
  const shell = document.createElement('nimi-shell');
  shell.setAttribute('app-id', 'io.github.nimiplatform.zotero');
  document.body.appendChild(shell);
  return shell;
}

describe('Zotero 3-Pane Workstation UI & Non-Intrusive Nimi v2 Contract', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mountFakeNimiShell();
  });

  it('opens offline with 12 papers, zero <nimi-model-pill> outside AI drawer, and switches APA/IEEE/Chicago/MLA/BibTeX live', () => {
    render(<App />);

    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('12');
    expect(screen.getByTestId('zot-open-ai-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('zot-ai-drawer')).toBeNull();

    // Non-intrusive: zero <nimi-model-pill> in workspace chrome
    expect(document.querySelector('nimi-model-pill')).toBeNull();

    // Citation style switching dynamically updates live bibliography preview
    const styleSelect = screen.getByTestId('zot-style-select') as HTMLSelectElement;
    const bibPreview = screen.getByTestId('zot-bib-preview');
    expect(styleSelect.value).toBe('apa');
    expect(bibPreview.textContent).toContain('(2022).');

    fireEvent.change(styleSelect, { target: { value: 'ieee' } });
    expect(bibPreview.textContent).toContain('[1]');

    fireEvent.change(styleSelect, { target: { value: 'chicago' } });
    expect(bibPreview.textContent).toContain('2022.');

    fireEvent.change(styleSelect, { target: { value: 'mla' } });
    expect(bibPreview.textContent).toContain('et al.');

    fireEvent.change(styleSelect, { target: { value: 'bibtex' } });
    expect(bibPreview.textContent).toContain('@article{');

    // Add a highlight annotation and extract annotations into a reading note
    fireEvent.click(screen.getByRole('button', { name: /Highlights/i }));
    fireEvent.change(screen.getByLabelText('Highlight page'), { target: { value: 'p. 2070' } });
    fireEvent.change(screen.getByLabelText('Highlighted passage'), {
      target: { value: 'Solar PV costs follow a remarkably stable Wright law curve.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(screen.getByText(/Wright law curve/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Extract to Note/i }));
    expect(screen.getByDisplayValue(/Extracted Annotations/)).toBeInTheDocument();
  });

  it('supports Parse Citation / Abstract mode in AI Research Librarian and nested collection + tag filtering', async () => {
    const parsedRefJson = JSON.stringify({
      kind: 'reference',
      itemType: 'journalArticle',
      title: 'CAP Twelve Years Later: How the Rules Have Changed',
      creators: [{ firstName: 'Eric', lastName: 'Brewer', role: 'author' }],
      year: 2012,
      venue: 'Computer',
      volume: '45',
      issue: '2',
      pages: '23–29',
      doi: '10.1109/MC.2012.37',
      abstractNote: 'Refines CAP tradeoffs for modern distributed systems.',
      tags: ['consensus', 'cap-theorem'],
      noteSummary: 'Partitions are rare recovery events rather than a binary design constraint.',
    });

    const streamTurn = vi.fn(async () => {
      async function* gen() {
        yield {
          type: 'delta',
          text: `\`\`\`json\n${parsedRefJson}\n\`\`\``,
          sequence: '1',
          itemIndex: 0,
        };
        yield { type: 'completed', sequence: '2' };
      }
      return Object.assign(gen(), { cancel: vi.fn(async () => {}) });
    });

    const mockRequireRuntime = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    }));

    render(<App requireRuntimeFn={mockRequireRuntime} />);

    // Filter by Distributed Systems nested collection (includes Consensus & Clocks children)
    fireEvent.click(screen.getByRole('button', { name: /^Distributed Systems$/i }));
    expect(screen.getByText(/Time, Clocks, and the Ordering of Events/)).toBeInTheDocument();
    expect(screen.queryByText(/A Safe Operating Space for Humanity/)).toBeNull();

    // Open AI drawer and switch to Parse Citation / Abstract mode
    fireEvent.click(screen.getByTestId('zot-open-ai-btn'));
    fireEvent.click(screen.getByRole('button', { name: /Parse Citation \/ Abstract/i }));
    fireEvent.click(screen.getByTestId('zot-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('zot-ai-generate-btn'));

    const saveBtn = await screen.findByTestId('zot-ai-save-btn');
    fireEvent.click(saveBtn);

    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('13');
    expect(screen.getByTestId('zot-bib-preview').textContent).toContain(
      'Brewer, E. (2012). CAP Twelve Years Later',
    );
  });

  it('completes AI Research Librarian synthesis + 1-click Save, incrementing zot-item-count from 12 to 13', async () => {
    const synthesisJson = JSON.stringify({
      kind: 'literature-review',
      title: 'Literature Synthesis: Consensus & Local-First Replication',
      summary:
        'Connects logical time (Lamport, 1978), Raft (Ongaro & Ousterhout, 2014), and CRDTs (Kleppmann et al., 2019).',
      synthesisMarkdown:
        '## Consensus vs Convergence\n(Lamport, 1978) introduced causal ordering while (Kleppmann et al., 2019) advocated local-first CRDTs.',
      citedKeys: ['lamport1978time', 'ongaro2014search', 'kleppmann2019localfirst'],
      researchGaps: [
        {
          gap: 'Verifiable Local-First Access Revocation',
          rationale: 'Combining offline CRDT convergence with strong revocation guarantees.',
        },
      ],
      tags: ['literature-review', 'local-first'],
    });

    const streamTurn = vi.fn(async () => {
      async function* gen() {
        yield {
          type: 'delta',
          text: `\`\`\`json\n${synthesisJson}\n\`\`\``,
          sequence: '1',
          itemIndex: 0,
        };
        yield { type: 'completed', sequence: '2' };
      }
      return Object.assign(gen(), { cancel: vi.fn(async () => {}) });
    });

    const scopeController = new AbortController();
    const mockRequireRuntime = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: scopeController.signal,
        client: { ai: { text: { streamTurn } } },
      } as unknown as NimiAppScope,
    }));

    render(<App requireRuntimeFn={mockRequireRuntime} />);
    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('12');

    // Open on-demand AI Research Librarian drawer
    fireEvent.click(screen.getByTestId('zot-open-ai-btn'));
    const drawer = screen.getByTestId('zot-ai-drawer');
    expect(drawer).toBeInTheDocument();

    // <nimi-model-pill slot-id="research_librarian"> mounted ONLY inside drawer
    const pill = drawer.querySelector('nimi-model-pill');
    expect(pill).not.toBeNull();
    expect(pill?.getAttribute('slot-id')).toBe('research_librarian');

    // Load sample prompt and generate
    fireEvent.click(screen.getByTestId('zot-ai-sample-btn'));
    const textarea = screen.getByTestId('zot-ai-input') as HTMLTextAreaElement;
    expect(textarea.value.length).toBeGreaterThan(20);

    fireEvent.click(screen.getByTestId('zot-ai-generate-btn'));

    const saveBtn = await screen.findByTestId('zot-ai-save-btn');
    expect(
      screen.getByText(/Literature Synthesis: Consensus & Local-First Replication/),
    ).toBeInTheDocument();

    // 1-click Save increments zot-item-count and closes drawer
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(screen.queryByTestId('zot-ai-drawer')).toBeNull();
    });
    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('13');
    expect(
      screen.getByDisplayValue('Literature Synthesis: Consensus & Local-First Replication'),
    ).toBeInTheDocument();
  });

  it('surfaces zot-ai-error on invalid AI JSON and cancels silently on NIMI_CONNECTION_REQUIRED', async () => {
    const invalidRequire = vi.fn(async () => ({
      ok: true as const,
      scope: {
        signal: new AbortController().signal,
        client: {
          ai: {
            text: {
              streamTurn: async () => {
                async function* gen() {
                  yield {
                    type: 'delta',
                    text: 'Plain text without valid JSON',
                    sequence: '1',
                    itemIndex: 0,
                  };
                  yield { type: 'completed', sequence: '2' };
                }
                return Object.assign(gen(), { cancel: async () => {} });
              },
            },
          },
        },
      } as unknown as NimiAppScope,
    }));

    const { unmount } = render(<App requireRuntimeFn={invalidRequire} />);
    fireEvent.click(screen.getByTestId('zot-open-ai-btn'));
    fireEvent.click(screen.getByTestId('zot-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('zot-ai-generate-btn'));
    expect(await screen.findByTestId('zot-ai-error')).toBeInTheDocument();
    unmount();

    const blockedRequire = vi.fn(async () => ({
      ok: false as const,
      reason: 'disconnected' as const,
      reasonCode: 'NIMI_CONNECTION_REQUIRED' as const,
      prompted: true,
    }));

    render(<App requireRuntimeFn={blockedRequire} />);
    fireEvent.click(screen.getByTestId('zot-open-ai-btn'));
    fireEvent.click(screen.getByTestId('zot-ai-sample-btn'));
    fireEvent.click(screen.getByTestId('zot-ai-generate-btn'));
    await waitFor(() => {
      expect(blockedRequire).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByTestId('zot-ai-error')).toBeNull();
  });

  it('retains all local references, edits, and BibTeX imports across transient nimi:scope-change({ scope: null, retained: true })', () => {
    const shell = mountFakeNimiShell();
    render(<App />);

    // Edit selected reference title locally
    const titleInput = screen.getByLabelText('Reference Title') as HTMLTextAreaElement;
    fireEvent.change(titleInput, {
      target: { value: 'Empirically Grounded Forecasts (Offline Edited)' },
    });

    // Import a BibTeX paper through the modal
    fireEvent.click(screen.getByRole('button', { name: /Import/i }));
    fireEvent.click(screen.getByRole('button', { name: /Load Sample BibTeX/i }));
    fireEvent.click(screen.getByRole('button', { name: /Import \(1\)/i }));
    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('13');

    // Simulate transient Nimi Runtime disconnect
    act(() => {
      shell.dispatchEvent(
        new CustomEvent('nimi:scope-change', {
          detail: {
            scope: null,
            retained: true,
            reason: 'transient-disconnect',
          },
        }),
      );
    });

    // All local references & edits remain 100% intact
    expect(screen.getByTestId('zot-item-count')).toHaveTextContent('13');
    expect(
      screen.getByText(/Empirically Grounded Forecasts \(Offline Edited\)/),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue(/CAP Twelve Years Later/)).toBeInTheDocument();
  });
});
