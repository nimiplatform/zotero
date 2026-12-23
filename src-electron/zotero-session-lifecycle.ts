import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';

export interface ZoteroStoppableCompanion {
  stop(): void;
  serve(): Promise<void>;
}

export interface ZoteroSessionLifecycleOptions {
  readonly createCompanion?: (
    services: NimiElectronAppBusinessServices,
  ) => ZoteroStoppableCompanion | null;
  readonly onClearCredentials?: () => Promise<void> | void;
  readonly resetRenderer: () => void;
  readonly onCompanionError?: (error: unknown) => void;
}

export interface ZoteroSessionLifecycleController {
  readonly onSessionReady: (services: NimiElectronAppBusinessServices) => void;
  readonly onSessionInvalidated: (cause?: unknown) => void;
  readonly stop: () => void;
}

/**
 * Unconditionally stops active companions, clears sensitive API credentials on
 * session invalidation, and resets the account-scoped renderer.
 */
export function createZoteroSessionLifecycleHandlers(
  options: ZoteroSessionLifecycleOptions,
): ZoteroSessionLifecycleController {
  let activeCompanion: ZoteroStoppableCompanion | undefined;

  return {
    onSessionReady(services: NimiElectronAppBusinessServices): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
      const nextCompanion = options.createCompanion?.(services) ?? null;
      if (!nextCompanion) return;
      activeCompanion = nextCompanion;
      void nextCompanion.serve().catch((error: unknown) => {
        options.onCompanionError?.(error);
      });
    },
    onSessionInvalidated(): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
      void Promise.resolve(options.onClearCredentials?.()).finally(() => {
        options.resetRenderer();
      });
    },
    stop(): void {
      activeCompanion?.stop();
      activeCompanion = undefined;
    },
  };
}
