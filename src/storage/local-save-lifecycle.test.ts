import { describe, expect, it } from "vitest";
import { BIS_LISTS_STORAGE_KEYS } from "./bis-lists/constants.ts";
import {
  LOAD_WARNING_CORRUPTED_SAVE,
  STORAGE_CONFLICT,
  TRACKER_STORAGE_KEYS,
} from "./constants.ts";
import type { SaveSnapshot, StorageKeys } from "./local-save.ts";
import {
  LocalSaveLifecycle,
  loadWorkingSave,
  type LocalSaveAdapter,
  type LocalSaveWriteAccess,
} from "./local-save-lifecycle.ts";
import type { DurableSave, PendingSave, WorkingSave } from "./pending-save.ts";

const keys: StorageKeys = { key: "test-save", legacyKey: "legacy-test-save" };

function createMemoryAdapter(initial: SaveSnapshot | null = null) {
  let current = initial;
  let pending: PendingSave | null = null;
  const durable = new Map<string, DurableSave>();
  const subscribers = new Set<(draftChanged: boolean) => void>();
  const waiting: Array<() => void> = [];
  let holdWrites = false;

  const adapter: LocalSaveAdapter = {
    hasWriteCoordination: () => true,
    readCurrentSnapshot: () => current ?? { current: null, legacy: null },
    readPending: () => pending,
    readDurable: (_key, id) => durable.get(id) ?? null,
    listDurable: (_key, saved) => [...durable.values()]
      .filter((draft) => draft.raw !== saved)
      .sort((left, right) => right.savedAt - left.savedAt),
    writePending: (_keys, value) => { pending = value; },
    writeDurable: (_key, draft) => { durable.set(draft.id, draft); },
    removeDurable: (_key, id) => { durable.delete(id); },
    withWriteAccess: <T>(
      _keys: StorageKeys,
      operation: (access: LocalSaveWriteAccess) => T,
      complete: (result: T) => void,
      fail: (error: unknown) => void,
    ) => {
      const access: LocalSaveWriteAccess = {
        readSnapshot: () => current ?? { current: null, legacy: null },
        readPending: () => pending,
        readDurable: (id) => durable.get(id) ?? null,
        writeSnapshot: (_snapshot, raw) => { current = { current: raw, legacy: null }; },
      };
      const run = () => {
        try { complete(operation(access)); } catch (error) { fail(error); }
      };
      if (holdWrites) waiting.push(run);
      else run();
    },
    subscribe: (_keys, listener) => {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
  };

  return {
    adapter,
    current: () => current,
    pending: () => pending,
    durable,
    subscribers,
    hold: () => { holdWrites = true; },
    release: () => {
      holdWrites = false;
      for (const run of waiting.splice(0)) run();
    },
    notify: (draftChanged: boolean) => {
      for (const subscriber of subscribers) subscriber(draftChanged);
    },
    setCurrent: (snapshot: SaveSnapshot) => { current = snapshot; },
  };
}

function initialSave(current: string | null = "saved"): WorkingSave<string> {
  return {
    state: current ?? "empty",
    loadWarning: null,
    snapshot: { current, legacy: null },
    pending: null,
  };
}

async function settleAsyncWork(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("LocalSaveLifecycle", () => {
  it.each([
    { name: "tracker", keys: TRACKER_STORAGE_KEYS },
    { name: "BiS", keys: BIS_LISTS_STORAGE_KEYS },
  ])("coalesces $name edits made while waiting for write access", async ({ keys: domainKeys }) => {
    const storage = createMemoryAdapter({ current: "saved", legacy: null });
    storage.hold();
    const lifecycle = new LocalSaveLifecycle(domainKeys, initialSave(), storage.adapter);
    lifecycle.start();

    lifecycle.stage("first edit");
    lifecycle.stage("latest edit");
    storage.release();
    await settleAsyncWork();

    expect(storage.current()?.current).toBe("latest edit");
    expect(lifecycle.getSnapshot().hasDraft).toBe(false);
  });

  it("keeps a recoverable draft without overwriting a conflicting active save", async () => {
    const storage = createMemoryAdapter({ current: "saved", legacy: null });
    const lifecycle = new LocalSaveLifecycle(keys, initialSave(), storage.adapter);
    lifecycle.start();
    storage.setCurrent({ current: "remote edit", legacy: null });
    lifecycle.stage("local edit");
    await settleAsyncWork();

    expect(storage.current()?.current).toBe("remote edit");
    expect(lifecycle.getSnapshot().saveError).toBe(STORAGE_CONFLICT);
    expect(lifecycle.getSnapshot().hasDraft).toBe(true);
    expect(storage.pending()?.raw).toBe("local edit");
  });

  it("resumes a valid tab journal but leaves malformed drafts unapplied", () => {
    const storage = createMemoryAdapter();
    storage.adapter.writePending(keys, {
      base: { current: "saved", legacy: null },
      raw: "draft",
      repair: false,
    });
    const loaded = initialSave();

    expect(loadWorkingSave(keys, loaded, (raw) => ({ state: raw, loadWarning: null }), storage.adapter))
      .toMatchObject({ state: "draft", pending: { raw: "draft" } });
    expect(loadWorkingSave(keys, loaded, () => ({ state: "ignored", loadWarning: LOAD_WARNING_CORRUPTED_SAVE }), storage.adapter))
      .toMatchObject({ state: "saved", pending: null });
  });

  it("refreshes available recovery drafts when the adapter reports a draft change", () => {
    const storage = createMemoryAdapter();
    const lifecycle = new LocalSaveLifecycle(keys, initialSave(), storage.adapter);
    lifecycle.start();
    storage.adapter.writeDurable(keys.key, {
      base: null,
      raw: "recoverable",
      repair: false,
      id: "draft-1",
      savedAt: 1,
    });
    storage.notify(true);

    expect(lifecycle.getSnapshot().drafts.map((draft) => draft.raw)).toEqual(["recoverable"]);
  });
});
