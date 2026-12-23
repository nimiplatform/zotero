import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  HardDrive,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Unplug,
  X,
} from 'lucide-react';
import {
  DEFAULT_ZOTERO_LOCAL_URL,
  DEFAULT_ZOTERO_WEB_URL,
  type ZoteroApiMode,
  type ZoteroEndpointConfig,
} from '@/core/zotero-api';

export interface ZoteroConnectionModalProps {
  readonly activeEndpoint: ZoteroEndpointConfig | null;
  readonly libraryVersion: number | null;
  readonly syncing: boolean;
  readonly connectionError: string | null;
  readonly onConnect: (payload: {
    readonly mode: ZoteroApiMode;
    readonly baseUrl: string;
    readonly userId: string;
    readonly apiKey: string;
  }) => Promise<void>;
  readonly onSyncNow: () => void;
  readonly onDisconnect: () => Promise<void>;
  readonly onClose: () => void;
}

export function ZoteroConnectionModal({
  activeEndpoint,
  libraryVersion,
  syncing,
  connectionError,
  onConnect,
  onSyncNow,
  onDisconnect,
  onClose,
}: ZoteroConnectionModalProps) {
  const [mode, setMode] = useState<ZoteroApiMode>(activeEndpoint?.mode ?? 'local');
  const [localUrl, setLocalUrl] = useState(
    activeEndpoint?.mode === 'local' ? activeEndpoint.baseUrl : DEFAULT_ZOTERO_LOCAL_URL,
  );
  const [webUrl, setWebUrl] = useState(
    activeEndpoint?.mode === 'web' ? activeEndpoint.baseUrl : DEFAULT_ZOTERO_WEB_URL,
  );
  const [userId, setUserId] = useState(
    activeEndpoint?.mode === 'web' ? activeEndpoint.userId : '',
  );
  const [apiKey, setApiKey] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConnect({
      mode,
      baseUrl: mode === 'local' ? localUrl : webUrl,
      userId: mode === 'local' ? '0' : userId,
      apiKey: mode === 'web' ? apiKey : '',
    });
    // Scrub local input state immediately after submit
    setApiKey('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Connect Zotero Library"
      data-testid="zot-connection-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
    >
      <div className="flex w-full max-w-xl flex-col overflow-hidden rounded-xl border border-[var(--zot-border)] bg-[var(--zot-surface)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--zot-border)] bg-[var(--zot-sidebar)] px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--zot-text)]">
              Connect Real Zotero Service
            </h2>
            <p className="text-[11px] text-[var(--zot-muted)]">
              Zotero 7 Desktop Local API or Zotero Web API v3 — zero mock data
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Zotero connection modal"
            onClick={onClose}
            className="rounded p-1 text-[var(--zot-muted)] hover:bg-[var(--zot-surface-hover)] hover:text-[var(--zot-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4 text-xs">
          {activeEndpoint && (
            <div
              data-testid="zot-active-connection-card"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-600/35 bg-emerald-500/10 px-3 py-2.5"
            >
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <div className="font-semibold text-[var(--zot-text)]">
                    Connected to{' '}
                    {activeEndpoint.mode === 'local'
                      ? 'Zotero 7 Desktop Local API'
                      : `Zotero Web API v3 (User ${activeEndpoint.userId})`}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--zot-text-secondary)]">
                    {activeEndpoint.baseUrl}
                    {libraryVersion !== null ? ` · Library v${libraryVersion}` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={onSyncNow}
                  data-testid="zot-sync-now-btn"
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--zot-border)] bg-[var(--zot-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--zot-text)] hover:border-[var(--zot-accent)] cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                  Sync Now
                </button>
                <button
                  type="button"
                  onClick={() => void onDisconnect()}
                  data-testid="zot-disconnect-btn"
                  className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-700 dark:text-red-300 cursor-pointer"
                >
                  <Unplug className="h-3 w-3" />
                  Disconnect
                </button>
              </div>
            </div>
          )}

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="zot-mode-local-btn"
              onClick={() => setMode('local')}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition cursor-pointer ${
                mode === 'local'
                  ? 'border-[var(--zot-accent)] bg-[var(--zot-accent-soft)] text-[var(--zot-accent)]'
                  : 'border-[var(--zot-border)] bg-[var(--zot-bg)] text-[var(--zot-text-secondary)]'
              }`}
            >
              <HardDrive className="h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">Zotero 7 Local API</div>
                <div className="text-[10px] opacity-80">127.0.0.1:23119 · Read-only</div>
              </div>
            </button>

            <button
              type="button"
              data-testid="zot-mode-web-btn"
              onClick={() => setMode('web')}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition cursor-pointer ${
                mode === 'web'
                  ? 'border-[var(--zot-accent)] bg-[var(--zot-accent-soft)] text-[var(--zot-accent)]'
                  : 'border-[var(--zot-border)] bg-[var(--zot-bg)] text-[var(--zot-text-secondary)]'
              }`}
            >
              <Cloud className="h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">Zotero Web API v3</div>
                <div className="text-[10px] opacity-80">api.zotero.org · Read + Note Sync</div>
              </div>
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            {mode === 'local' ? (
              <>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--zot-text-secondary)]">
                    Zotero 7 Local API URL (Loopback)
                  </span>
                  <input
                    type="url"
                    value={localUrl}
                    onChange={(e) => setLocalUrl(e.target.value)}
                    data-testid="zot-local-url-input"
                    placeholder="http://127.0.0.1:23119"
                    className="w-full rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                  />
                </label>
                <p className="rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-3 py-2 text-[11px] leading-relaxed text-[var(--zot-text-secondary)]">
                  In Zotero 7 Desktop, open <strong>Settings → Advanced</strong> and enable{' '}
                  <em>“Allow other applications on this computer to communicate with Zotero”</em>.
                  Reads collections, items, child notes, and local PDF/text attachments from{' '}
                  <code className="font-mono">/api/users/0/</code> without an API key.
                </p>
              </>
            ) : (
              <>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--zot-text-secondary)]">
                    Zotero Web API v3 Base URL
                  </span>
                  <input
                    type="url"
                    value={webUrl}
                    onChange={(e) => setWebUrl(e.target.value)}
                    data-testid="zot-web-url-input"
                    placeholder="https://api.zotero.org"
                    className="w-full rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-[var(--zot-text-secondary)]">
                      Zotero Numeric User ID
                    </span>
                    <input
                      type="text"
                      value={userId}
                      onChange={(e) => setUserId(e.target.value)}
                      data-testid="zot-userid-input"
                      placeholder="e.g. 1234567"
                      className="w-full rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--zot-text-secondary)]">
                      <KeyRound className="h-3 w-3" />
                      <span>Personal API Key (Zotero-API-Key)</span>
                    </span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      data-testid="zot-apikey-input"
                      placeholder="Paste personal Zotero key"
                      className="w-full rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--zot-text)] focus:border-[var(--zot-accent)] focus:outline-none"
                    />
                  </label>
                </div>

                <div className="flex items-start gap-2 rounded-md border border-[var(--zot-border)] bg-[var(--zot-bg)] px-3 py-2 text-[11px] text-[var(--zot-text-secondary)]">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--zot-accent)]" />
                  <span>
                    Encrypted with OS <code className="font-mono">safeStorage</code> in Desktop (or
                    session-only memory if unavailable). Never persisted in plaintext, never logged,
                    never sent to AI prompts, and cleared immediately on disconnect or Nimi revocation.
                  </span>
                </div>
              </>
            )}

            {connectionError && (
              <div
                role="alert"
                data-testid="zot-connection-error"
                className="flex items-start gap-2 rounded-md border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-700 dark:text-red-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{connectionError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-[var(--zot-border)] px-3 py-1.5 text-xs font-medium text-[var(--zot-text-secondary)] hover:bg-[var(--zot-surface-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={syncing}
                data-testid="zot-connection-submit-btn"
                className="inline-flex items-center gap-1.5 rounded-md bg-[var(--zot-accent)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--zot-accent-hover)] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Connecting & Syncing…' : 'Connect & Sync Library'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
