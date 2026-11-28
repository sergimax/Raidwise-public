import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { StorageKeys } from "../storage/local-save.ts";
import type { WorkingSave } from "../storage/pending-save.ts";
import { browserLocalSaveAdapter } from "../storage/browser-local-save-adapter.ts";
import { LocalSaveLifecycle } from "../storage/local-save-lifecycle.ts";

/** React adapter for the local save lifecycle. */
export function useLocalSave<T>(
  keys: StorageKeys,
  initial: WorkingSave<T>,
  state: T,
  serialize: (state: T) => string,
) {
  const [lifecycle] = useState(() =>
    new LocalSaveLifecycle(keys, initial, browserLocalSaveAdapter),
  );
  const save = useSyncExternalStore(
    lifecycle.subscribe,
    lifecycle.getSnapshot,
    lifecycle.getSnapshot,
  );
  const observedState = useRef(state);

  useEffect(() => lifecycle.start(), [lifecycle]);

  useLayoutEffect(() => {
    if (observedState.current === state) return;
    observedState.current = state;
    // Stage the serialized edit before the browser can navigate away.
    lifecycle.stage(serialize(state));
  }, [lifecycle, serialize, state]);

  useEffect(() => {
    if (!save.hasDraft || !save.tabOnlyDraft) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!lifecycle.hasPendingDraft()) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [lifecycle, save.hasDraft, save.tabOnlyDraft]);

  const exportStorageDraft = useCallback(() => serialize(state), [serialize, state]);
  const getRestoreSnapshot = useCallback(
    () => lifecycle.getRestoreSnapshot(),
    [lifecycle],
  );
  const recoverStorage = useCallback(
    () => lifecycle.recover(serialize(state)),
    [lifecycle, serialize, state],
  );
  const retryStorageSave = useCallback(
    () => lifecycle.retry(serialize(state)),
    [lifecycle, serialize, state],
  );
  const openStorageDraft = useCallback(
    (id: string) => lifecycle.openDraft(id),
    [lifecycle],
  );
  const discardStorageDraft = useCallback(
    () => lifecycle.discardDraft(),
    [lifecycle],
  );

  return useMemo(() => ({
    storageLoadWarning: save.loadWarning,
    storageSaveError: save.saveError,
    storageOriginal: save.original,
    storageSaving: save.saving,
    storageHasDraft: save.hasDraft,
    storageVolatileDraft: save.volatileDraft,
    storageTabOnlyDraft: save.hasDraft && save.tabOnlyDraft,
    storageDrafts: save.drafts,
    openStorageDraft,
    exportStorageDraft,
    getRestoreSnapshot,
    recoverStorage: lifecycle.canRecover() ? recoverStorage : undefined,
    retryStorageSave: lifecycle.canRetry() ? retryStorageSave : undefined,
    discardStorageDraft,
  }), [
    discardStorageDraft,
    exportStorageDraft,
    getRestoreSnapshot,
    lifecycle,
    openStorageDraft,
    recoverStorage,
    retryStorageSave,
    save,
  ]);
}
