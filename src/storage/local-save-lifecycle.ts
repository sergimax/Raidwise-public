import {
  LOAD_WARNING_CORRUPTED_SAVE,
  STORAGE_CONFLICT,
  STORAGE_LOCK_UNAVAILABLE,
  STORAGE_READ_FAILED,
} from "./constants.ts";
import {
  getWriteError,
  sameSnapshot,
  type LoadWarning,
  type LoadedSave,
  type ParsedSave,
  type SaveError,
  type SaveSnapshot,
  type StorageKeys,
} from "./local-save.ts";
import {
  samePendingSave,
  type DurableSave,
  type PendingSave,
  type WorkingSave,
} from "./pending-save.ts";
import { generateUUID } from "../uuid.ts";

export type LocalSaveLifecycleView = {
  loadWarning: LoadWarning | null;
  saveError: SaveError | null;
  original: string | null;
  saving: boolean;
  hasDraft: boolean;
  volatileDraft: boolean;
  tabOnlyDraft: boolean;
  drafts: DurableSave[];
};

export type LocalSaveWriteAccess = {
  readSnapshot: () => SaveSnapshot;
  readPending: () => PendingSave | null;
  readDurable: (id: string) => DurableSave | null;
  writeSnapshot: (snapshot: SaveSnapshot, raw: string) => void;
};

/** Browser storage and cross-tab coordination required by the save lifecycle. */
export type LocalSaveAdapter = {
  hasWriteCoordination: () => boolean;
  readCurrentSnapshot: (keys: StorageKeys) => SaveSnapshot;
  readPending: (keys: StorageKeys) => PendingSave | null;
  readDurable: (key: string, id: string) => DurableSave | null;
  listDurable: (key: string, saved: string | null | undefined) => DurableSave[];
  writePending: (keys: StorageKeys, pending: PendingSave | null) => void;
  writeDurable: (key: string, draft: DurableSave) => void;
  removeDurable: (key: string, id: string) => void;
  withWriteAccess: <T>(
    keys: StorageKeys,
    operation: (access: LocalSaveWriteAccess) => T,
    complete: (result: T) => void,
    fail: (error: unknown) => void,
  ) => void;
  subscribe: (
    keys: StorageKeys,
    listener: (draftChanged: boolean) => void,
  ) => () => void;
};

export class LocalSaveAdapterError extends Error {
  readonly saveError: SaveError;

  constructor(saveError: SaveError) {
    super(saveError);
    this.saveError = saveError;
  }
}

export class LocalSaveLifecycle<T> {
  private readonly keys: StorageKeys;
  private readonly adapter: LocalSaveAdapter;
  private readonly listeners = new Set<() => void>();
  private readonly original: string | null;
  private readonly canRepairSection: boolean;
  private expected: SaveSnapshot | null;
  private pending: PendingSave | null;
  private journal: PendingSave | null;
  private durableId: string | undefined;
  private resumedId: string | undefined;
  private scheduled = false;
  private started = false;
  private unsubscribe: (() => void) | undefined;
  private view: LocalSaveLifecycleView;

  constructor(
    keys: StorageKeys,
    initial: WorkingSave<T>,
    adapter: LocalSaveAdapter,
  ) {
    this.keys = keys;
    this.adapter = adapter;
    this.expected = initial.pending ? initial.pending.base : initial.snapshot;
    this.pending = initial.pending;
    this.journal = initial.pending;
    this.durableId = initial.pending?.id;
    this.resumedId = initial.pending?.id;
    this.original = initial.loadWarning
      ? initial.snapshot?.workspaceOriginal ?? initial.snapshot?.current ?? initial.snapshot?.legacy ?? null
      : null;
    this.canRepairSection = initial.loadWarning === LOAD_WARNING_CORRUPTED_SAVE &&
      initial.snapshot?.workspaceOriginal === undefined;
    const saveError = initial.pending && initial.snapshot &&
      initial.snapshot.current !== initial.pending.raw &&
      !sameSnapshot(initial.snapshot, initial.pending.base)
      ? STORAGE_CONFLICT
      : null;
    this.view = {
      loadWarning: initial.loadWarning,
      saveError,
      original: this.original,
      saving: false,
      hasDraft: initial.pending !== null,
      volatileDraft: false,
      drafts: adapter.listDurable(keys.key, initial.snapshot?.current),
      tabOnlyDraft: Boolean(initial.pending &&
        (!initial.pending.id || !adapter.readDurable(keys.key, initial.pending.id))),
    };
  }

  getSnapshot = (): LocalSaveLifecycleView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  start(): () => void {
    if (!this.started) {
      this.started = true;
      this.unsubscribe = this.adapter.subscribe(this.keys, this.refreshFromStorage);
      if (this.canCommitPending()) this.scheduleWrite();
    }
    return () => {
      if (!this.started) return;
      this.unsubscribe?.();
      this.unsubscribe = undefined;
      this.started = false;
    };
  }

  stage(raw: string, repair = this.pending?.repair ?? false): void {
    const draft: DurableSave = {
      base: this.expected,
      raw,
      repair,
      id: generateUUID(),
      savedAt: Date.now(),
    };
    this.pending = draft;
    this.updateView({ hasDraft: true });
    let savedInSession = false;
    let savedDurably = false;
    try {
      this.adapter.writePending(this.keys, draft);
      this.journal = draft;
      savedInSession = true;
    } catch {
      // Durable storage can still preserve this working copy.
    }
    try {
      this.adapter.writeDurable(this.keys.key, draft);
      savedDurably = true;
      const previousId = this.durableId;
      this.durableId = draft.id;
      if (previousId && previousId !== this.resumedId) {
        try { this.adapter.removeDurable(this.keys.key, previousId); } catch { /* Keep the older copy. */ }
      }
    } catch {
      // Keep a previous durable revision and the current working copy.
    }
    this.updateView({
      tabOnlyDraft: !savedDurably,
      volatileDraft: !savedDurably && !savedInSession,
    });
    if (!this.view.loadWarning || (repair && this.canRepairSection)) {
      this.scheduleWrite();
    }
  }

  getRestoreSnapshot(): SaveSnapshot | null {
    return this.pending || (this.view.loadWarning &&
      this.view.loadWarning !== LOAD_WARNING_CORRUPTED_SAVE)
      ? null
      : this.expected;
  }

  canRecover(): boolean {
    return this.canRepairSection && this.original !== null;
  }

  canRetry(): boolean {
    return this.view.hasDraft && !this.view.loadWarning;
  }

  recover(raw: string): void {
    if (this.canRecover()) this.stage(raw, true);
  }

  retry(raw: string): void {
    if (this.canRetry()) this.stage(raw, false);
  }

  hasPendingDraft(): boolean {
    return this.pending !== null;
  }

  openDraft(id: string): boolean {
    if (this.pending) return false;
    const draft = this.adapter.readDurable(this.keys.key, id);
    if (!draft) return false;
    try {
      this.adapter.writePending(this.keys, draft);
      return true;
    } catch {
      return false;
    }
  }

  discardDraft(): boolean {
    try {
      this.adapter.writePending(this.keys, null);
      if (this.durableId) this.adapter.removeDurable(this.keys.key, this.durableId);
      if (this.resumedId && this.resumedId !== this.durableId) {
        this.adapter.removeDurable(this.keys.key, this.resumedId);
      }
      this.durableId = undefined;
      this.resumedId = undefined;
      this.pending = null;
      this.journal = null;
      return true;
    } catch (error) {
      this.updateView({ saveError: this.toSaveError(error) });
      return false;
    }
  }

  private readonly refreshFromStorage = (draftChanged: boolean): void => {
    if (draftChanged) {
      this.updateView({
        drafts: this.adapter.listDurable(this.keys.key, this.expected?.current),
      });
      return;
    }
    try {
      const snapshot = this.adapter.readCurrentSnapshot(this.keys);
      this.updateView({
        drafts: this.adapter.listDurable(this.keys.key, snapshot.current ?? snapshot.legacy),
        ...(this.expected && !sameSnapshot(snapshot, this.expected)
          ? { saveError: STORAGE_CONFLICT }
          : {}),
      });
    } catch {
      this.updateView({ saveError: STORAGE_READ_FAILED });
    }
  };

  private canCommitPending(): boolean {
    return Boolean(this.pending &&
      (!this.view.loadWarning || (this.pending.repair && this.canRepairSection)));
  }

  private scheduleWrite(): void {
    if (this.scheduled || !this.pending) return;
    if (!this.adapter.hasWriteCoordination()) {
      this.updateView({ saveError: STORAGE_LOCK_UNAVAILABLE });
      return;
    }
    this.scheduled = true;
    this.updateView({ saving: true });
    this.requestWrite();
  }

  private requestWrite(): void {
    const queuedDraft = this.pending;
    if (!queuedDraft) {
      this.scheduled = false;
      this.updateView({ saving: false });
      return;
    }
    let writingDraft = queuedDraft;
    this.adapter.withWriteAccess(
      this.keys,
      (access) => {
        const currentDraft = this.pending;
        if (!currentDraft) return undefined;
        writingDraft = currentDraft;
        const snapshot = access.readSnapshot();
        const sessionDraft = access.readPending();
        const ownsSession = samePendingSave(sessionDraft, this.journal);
        const ownsDurable = currentDraft.id !== undefined &&
          samePendingSave(access.readDurable(currentDraft.id), currentDraft);
        const ownsJournal = sessionDraft
          ? ownsSession
          : ownsDurable || (this.journal === null && this.durableId === undefined);
        if (snapshot.current !== currentDraft.raw) {
          if (!ownsJournal) {
            this.updateView({ saveError: STORAGE_READ_FAILED });
            return undefined;
          }
          if (!currentDraft.base || !sameSnapshot(snapshot, currentDraft.base)) {
            this.updateView({ saveError: STORAGE_CONFLICT });
            return undefined;
          }
          access.writeSnapshot(snapshot, currentDraft.raw);
        }
        this.expected = { current: currentDraft.raw, legacy: null };
        return () => this.acknowledge(currentDraft, ownsSession);
      },
      (acknowledge) => {
        acknowledge?.();
        this.finishWrite(writingDraft);
      },
      (error) => {
        this.updateView({ saveError: this.toSaveError(error) });
        this.finishWrite(writingDraft);
      },
    );
  }

  private acknowledge(draft: PendingSave, ownsSession: boolean): void {
    if (draft.repair) this.updateView({ loadWarning: null });
    if (this.pending !== draft) return;
    try {
      if (ownsSession && samePendingSave(this.adapter.readPending(this.keys), this.journal)) {
        this.adapter.writePending(this.keys, null);
        this.journal = null;
      }
    } catch {
      // A replay of an already committed draft is safe.
    }
    const completedIds = new Set([this.durableId, this.resumedId]);
    for (const id of completedIds) {
      if (!id) continue;
      try { this.adapter.removeDurable(this.keys.key, id); } catch { /* The committed copy remains available. */ }
    }
    this.durableId = undefined;
    this.resumedId = undefined;
    this.pending = null;
    this.updateView({
      drafts: this.view.drafts.filter(({ id }) => !completedIds.has(id)),
      hasDraft: false,
      volatileDraft: false,
      tabOnlyDraft: false,
      saveError: null,
    });
  }

  private finishWrite(draft: PendingSave): void {
    if (this.pending && this.pending !== draft) {
      this.requestWrite();
    } else {
      this.scheduled = false;
      this.updateView({ saving: false });
    }
  }

  private toSaveError(error: unknown): SaveError {
    return error instanceof LocalSaveAdapterError ? error.saveError : getWriteError(error);
  }

  private updateView(update: Partial<LocalSaveLifecycleView>): void {
    this.view = { ...this.view, ...update };
    for (const listener of this.listeners) listener();
  }
}

export function loadWorkingSave<T>(
  keys: StorageKeys,
  loaded: LoadedSave<T>,
  parse: (raw: string) => ParsedSave<T>,
  adapter: Pick<LocalSaveAdapter, "readPending">,
): WorkingSave<T> {
  const pending = adapter.readPending(keys);
  if (!pending) return { ...loaded, pending: null };
  const draft = parse(pending.raw);
  return draft.loadWarning
    ? { ...loaded, pending: null }
    : { ...loaded, state: draft.state, pending };
}
