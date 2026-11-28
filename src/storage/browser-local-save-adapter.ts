import {
  readSnapshot,
  saveLockName,
  writeSnapshot,
  type StorageKeys,
} from "./local-save.ts";
import { STORAGE_LOCK_UNAVAILABLE } from "./constants.ts";
import {
  durableDraftPrefix,
  listDurableSaves,
  readDurableSave,
  readPendingSave,
  removeDurableSave,
  writeDurableSave,
  writePendingSave,
} from "./pending-save.ts";
import {
  LocalSaveAdapterError,
  type LocalSaveAdapter,
  type LocalSaveWriteAccess,
} from "./local-save-lifecycle.ts";
import { withSaveVisibility } from "./save-visibility.ts";
import { WORKSPACE_SAVE_KEY, WORKSPACE_SAVE_LOCK, workspaceSection } from "./workspace-save.ts";

/** Adapter for browser persistence and cross-tab write coordination. */
export const browserLocalSaveAdapter: LocalSaveAdapter = {
  hasWriteCoordination: () => typeof navigator !== "undefined" && Boolean(navigator.locks),
  readCurrentSnapshot: readSnapshot,
  readPending: readPendingSave,
  readDurable: readDurableSave,
  listDurable: listDurableSaves,
  writePending: writePendingSave,
  writeDurable: writeDurableSave,
  removeDurable: removeDurableSave,
  withWriteAccess<T>(
    keys: StorageKeys,
    operation: (access: LocalSaveWriteAccess) => T,
    complete: (result: T) => void,
    fail: (error: unknown) => void,
  ): void {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) {
      fail(new LocalSaveAdapterError(STORAGE_LOCK_UNAVAILABLE));
      return;
    }

    const flush = () => {
      try {
        const result = withSaveVisibility(locks, (commit) => operation({
          readSnapshot: () => readSnapshot(keys),
          readPending: () => readPendingSave(keys),
          readDurable: (id) => readDurableSave(keys.key, id),
          writeSnapshot: (snapshot, raw) => commit(() => writeSnapshot(keys, snapshot, raw)),
        }));
        if (result instanceof Promise) return result.then(complete).catch(fail);
        complete(result);
      } catch (error) {
        fail(error);
      }
    };

    try {
      void locks.request(saveLockName(keys.key), () => {
        if (workspaceSection(keys.key) && localStorage.getItem(WORKSPACE_SAVE_KEY) !== null) {
          return locks.request(WORKSPACE_SAVE_LOCK, flush);
        }
        return flush();
      }).catch(fail);
    } catch (error) {
      fail(error);
    }
  },
  subscribe(keys: StorageKeys, listener: (draftChanged: boolean) => void): () => void {
    const checkForChange = (event: StorageEvent) => {
      if (event.key?.startsWith(durableDraftPrefix(keys.key))) {
        listener(true);
        return;
      }
      if (event.key !== null && event.key !== keys.key && event.key !== keys.legacyKey &&
        !(event.key === WORKSPACE_SAVE_KEY && workspaceSection(keys.key))) return;
      listener(false);
    };
    window.addEventListener("storage", checkForChange);
    return () => window.removeEventListener("storage", checkForChange);
  },
};
