import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  isNimiSlotReady,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppScope,
  type NimiAppSessionSnapshot,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
  type NimiShellElement,
  type NimiShellSlotState,
} from '@nimiplatform/app-shell';
import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
} from '@nimiplatform/sdk/app';

export const SLOT_RESEARCH_LIBRARIAN = 'research_librarian';
export const ZOTERO_AI_MAX_TOKENS = 2400;

export {
  getNimiShell,
  isNimiConnectionRequiredResult,
  isNimiSlotReady,
  NIMI_CONNECTION_REQUIRED_REASON_CODE,
  requireNimiRuntime,
  waitForNimiShell,
};
export type {
  NimiAppScope,
  NimiAppSessionSnapshot,
  NimiRequireRuntimeOptions,
  NimiRequireRuntimeResult,
  NimiShellElement,
  NimiShellSlotState,
};

export type RequireRuntimeFn = (
  options?: NimiRequireRuntimeOptions,
) => Promise<NimiRequireRuntimeResult>;

let requireRuntimeOverride: RequireRuntimeFn | null = null;
const activeCancelHandlers = new Set<() => void>();
let accountEpoch = 0;

/**
 * Monotonic epoch incremented on revocation (`snapshot.revoked === true`),
 * explicit sign-out, or account/view switch (`view.viewKey` change).
 * Guards async AI synthesis streams and Zotero sync write-backs.
 */
export function getAccountEpoch(): number {
  return accountEpoch;
}

export function advanceAccountEpoch(): number {
  accountEpoch += 1;
  return accountEpoch;
}

export function setRequireRuntimeOverride(fn: RequireRuntimeFn | null): void {
  requireRuntimeOverride = fn;
}

export function isLibrarianSlotConfigured(
  slot: NimiShellSlotState | null | undefined,
): boolean {
  if (!slot) return false;
  if (isNimiSlotReady(slot)) return true;
  return (
    slot.posture === 'local-configured' ||
    slot.posture === 'cloud-configured' ||
    slot.posture === 'external-configured'
  );
}

export function registerActiveNimiOperation(cancel: () => void): () => void {
  activeCancelHandlers.add(cancel);
  return () => {
    activeCancelHandlers.delete(cancel);
  };
}

export function abortAllActiveNimiOperations(): number {
  const handlers = [...activeCancelHandlers];
  activeCancelHandlers.clear();
  for (const cancel of handlers) {
    try {
      cancel();
    } catch {
      // Best-effort abort on disconnect or unmount
    }
  }
  return handlers.length;
}

export interface StreamLibrarianOptions {
  readonly feature?: string;
  readonly messages: readonly NimiLocalAppTextMessage[];
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly signal?: AbortSignal;
  readonly onDelta?: (chunk: string, fullText: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}

export type StreamLibrarianResult =
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'canceled'; readonly text: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'failed'; readonly message: string; readonly text: string };

/**
 * Streams an on-demand AI Research Librarian turn through Nimi Runtime using
 * the declared `research_librarian` slot with `accountEpoch` async write-back guard.
 */
export async function streamResearchLibrarianTurn(
  options: StreamLibrarianOptions,
): Promise<StreamLibrarianResult> {
  const startEpoch = getAccountEpoch();
  const requireFn = options.requireRuntimeFn ?? requireRuntimeOverride ?? requireNimiRuntime;
  const runtime = await requireFn({
    feature: options.feature ?? 'AI Research Librarian',
    slotId: SLOT_RESEARCH_LIBRARIAN,
    ...(options.signal ? { signal: options.signal } : {}),
  });

  if (startEpoch !== getAccountEpoch()) {
    return { status: 'canceled', text: '' };
  }

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  let fullText = '';
  let aborted = false;

  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: SLOT_RESEARCH_LIBRARIAN },
    messages: options.messages,
    maxTokens: options.maxTokens ?? ZOTERO_AI_MAX_TOKENS,
    temperature: options.temperature ?? 0.45,
  });

  const cancelStream = () => {
    aborted = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(cancelStream);
  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    if (aborted || startEpoch !== getAccountEpoch()) {
      cancelStream();
      return { status: 'canceled', text: '' };
    }

    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (
        aborted ||
        startEpoch !== getAccountEpoch() ||
        options.signal?.aborted ||
        scope.signal.aborted
      ) {
        cancelStream();
        return { status: 'canceled', text: '' };
      }
      if (event.type === 'delta' && event.text) {
        fullText += event.text;
        options.onDelta?.(event.text, fullText);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI Research Librarian request failed'}${hint}`,
          text: fullText,
        };
      } else if (event.type === 'completed') {
        if (startEpoch !== getAccountEpoch()) {
          return { status: 'canceled', text: '' };
        }
        return { status: 'completed', text: fullText };
      }
    }
    return aborted || startEpoch !== getAccountEpoch()
      ? { status: 'canceled', text: '' }
      : { status: 'completed', text: fullText };
  } catch (error) {
    if (
      aborted ||
      startEpoch !== getAccountEpoch() ||
      options.signal?.aborted ||
      scope.signal.aborted
    ) {
      return { status: 'canceled', text: '' };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      text: fullText,
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}

export interface PassiveLifecycleCallbacks {
  readonly onAbortInFlightWork?: () => void;
  /** Same-view transient disconnect: local drafts & working views MUST stay intact. */
  readonly onTransientDisconnect?: () => void;
  /** True revocation, sign-out, or account switch: clear private Zotero remote state, API keys, and AI outputs. */
  readonly onAccountSessionCleared?: (reason: 'revoked' | 'signed-out' | 'account-switch') => void;
  readonly onRevoked?: (reasonCode?: string) => void;
  readonly onViewKeyChange?: (viewKey: string | null) => void;
  readonly shell?: NimiShellElement | null;
}

export interface PassiveLifecycleController {
  readonly isRevocationLatched: () => boolean;
  readonly getCurrentViewKey: () => string | null;
  readonly getEpoch: () => number;
  readonly dispose: () => void;
}

/**
 * Hard-cut App Shell 0.28.0 lifecycle controller.
 * - Solely inspects `snapshot.revoked` (boolean), `snapshot.view` (`NimiAppView | null`, stable `view.viewKey`),
 *   and `snapshot.identity`.
 * - NEVER treats `snapshot.view === null` alone as revocation.
 * - Same-view transient disconnect preserves local drafts; revocation/sign-out/account-switch advances
 *   monotonic `accountEpoch`, aborts in-flight AI/Zotero work, and clears private remote state & API keys.
 */
export function createPassiveNimiLifecycleController(
  callbacks: PassiveLifecycleCallbacks = {},
): PassiveLifecycleController {
  const controller = new AbortController();
  const { signal } = controller;
  let previous: NimiAppSessionSnapshot | undefined;

  const update = (snapshot: NimiAppSessionSnapshot) => {
    const { identity, revoked, view } = snapshot;
    const scope = revoked ? null : view?.scope ?? null;
    const viewKey = revoked ? null : view?.viewKey ?? null;
    const beforeScope = previous && !previous.revoked ? previous.view?.scope ?? null : null;
    const beforeKey = previous && !previous.revoked ? previous.view?.viewKey ?? null : null;

    const changedIdentity =
      previous?.identity.status === 'signed-in' &&
      identity.status === 'signed-in' &&
      previous.identity.viewKey !== identity.viewKey;

    if (
      previous &&
      previous.revoked === revoked &&
      previous.identity.status === identity.status &&
      !changedIdentity &&
      beforeScope === scope &&
      beforeKey === viewKey
    ) {
      return;
    }

    const newlyRevoked = revoked && !previous?.revoked;
    const signedOutNow =
      !revoked &&
      identity.status === 'signed-out' &&
      Boolean(previous && (previous.identity.status === 'signed-in' || previous.revoked));
    const replacedView = beforeKey !== null && viewKey !== null && beforeKey !== viewKey;
    const accountSwitched = !newlyRevoked && !signedOutNow && (changedIdentity || replacedView);

    const shouldClear = newlyRevoked || signedOutNow || accountSwitched;
    const droppedScope = beforeScope !== null && scope !== beforeScope;

    previous = snapshot;

    if (shouldClear) {
      advanceAccountEpoch();
    }
    if (droppedScope || shouldClear) {
      abortAllActiveNimiOperations();
      callbacks.onAbortInFlightWork?.();
    }

    if (newlyRevoked) {
      callbacks.onAccountSessionCleared?.('revoked');
      callbacks.onRevoked?.(snapshot.issue?.reasonCode);
    } else if (signedOutNow) {
      callbacks.onAccountSessionCleared?.('signed-out');
    } else if (accountSwitched) {
      callbacks.onAccountSessionCleared?.('account-switch');
    } else if (droppedScope && !scope) {
      callbacks.onTransientDisconnect?.();
    }

    if (beforeKey !== viewKey) {
      callbacks.onViewKeyChange?.(viewKey);
    }
  };

  const bind = (shell: NimiShellElement) => {
    if (signal.aborted) return;
    const sync = () => {
      if (shell.snapshot) {
        update(shell.snapshot);
      }
    };
    shell.addEventListener('nimi:ready', sync, { signal });
    shell.addEventListener('nimi:state-change', sync, { signal });
    if (shell.snapshot) {
      sync();
    }
  };

  const shell = callbacks.shell ?? getNimiShell();
  if (shell) {
    bind(shell);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ signal, timeoutMs: 8_000 }).then(bind, () => undefined);
  }

  return {
    isRevocationLatched: () => previous?.revoked ?? false,
    getCurrentViewKey: () =>
      previous && !previous.revoked ? previous.view?.viewKey ?? null : null,
    getEpoch: () => getAccountEpoch(),
    dispose: () => controller.abort(),
  };
}

export function attachPassiveNimiLifecycle(
  callbacks: PassiveLifecycleCallbacks = {},
  options: { readonly shell?: NimiShellElement | null } = {},
): () => void {
  return createPassiveNimiLifecycleController({
    ...callbacks,
    shell: options.shell ?? callbacks.shell,
  }).dispose;
}
