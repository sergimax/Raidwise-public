import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unholyDeathKnightBis } from "../data/bis-presets/unholy-death-knight.ts";
import {
  BIS_LISTS_SCHEMA_VERSION,
  BIS_LISTS_STORAGE_KEY,
} from "../storage/bis-lists/constants.ts";
import { saveLocalBisListsState } from "../storage/bis-lists/index.ts";
import { ClassName } from "../types/characters.ts";
import { specBisStorageKey } from "../utils/bis-preset-policy.ts";
import { useBisListsDomain } from "./use-bis-lists-domain.ts";
import { LOAD_WARNING_UNSUPPORTED_SAVE, STORAGE_CONFLICT, STORAGE_QUOTA_EXCEEDED } from "../storage/constants.ts";

const builtInPresetId = unholyDeathKnightBis.presets[0]!.id;
const storageKey = specBisStorageKey(ClassName.DeathKnight, "Unholy");

function readPersistedBisLists() {
  const raw = localStorage.getItem(BIS_LISTS_STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

describe("useBisListsDomain", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps a future schema on mount, edit, and unmount", () => {
    const raw = JSON.stringify({ schemaVersion: 999, entries: { future: "keep me" } });
    localStorage.setItem(BIS_LISTS_STORAGE_KEY, raw);
    const { result, unmount } = renderHook(() => useBisListsDomain());
    act(() => result.current.selectPreset(ClassName.DeathKnight, "Unholy", builtInPresetId));
    expect(result.current.storageLoadWarning).toBe(LOAD_WARNING_UNSUPPORTED_SAVE);
    expect(result.current.storageOriginal).toBe(raw);
    expect(result.current.recoverStorage).toBeUndefined();
    unmount();
    expect(localStorage.getItem(BIS_LISTS_STORAGE_KEY)).toBe(raw);
  });

  it("does not overwrite lists created by another tab", () => {
    const first = renderHook(() => useBisListsDomain());
    const second = renderHook(() => useBisListsDomain());
    act(() => first.result.current.savePresetByName(ClassName.DeathKnight, "Unholy", "First", []));
    const saved = localStorage.getItem(BIS_LISTS_STORAGE_KEY);
    act(() => second.result.current.selectPreset(ClassName.DeathKnight, "Unholy", builtInPresetId));
    expect(second.result.current.storageSaveError).toBe(STORAGE_CONFLICT);
    expect(saved).not.toBeNull();
    expect(localStorage.getItem(BIS_LISTS_STORAGE_KEY)).toBe(saved);
  });

  it("selectPreset persists the selection and keeps local presets", () => {
    const { result } = renderHook(() => useBisListsDomain());

    act(() => {
      result.current.savePresetByName(ClassName.DeathKnight, "Unholy", "Local A", [
        { slot: 1, itemIds: [54581] },
      ]);
    });

    act(() => {
      result.current.selectPreset(
        ClassName.DeathKnight,
        "Unholy",
        builtInPresetId,
      );
    });

    const presets = result.current.getPresetsForSpec(
      ClassName.DeathKnight,
      "Unholy",
    );
    expect(result.current.getSelectedPreset(ClassName.DeathKnight, "Unholy")?.id).toBe(
      builtInPresetId,
    );
    expect(presets.some((preset) => preset.id.startsWith("local-"))).toBe(true);

    const persisted = readPersistedBisLists();
    expect(persisted.entries[storageKey].selectedPresetId).toBe(builtInPresetId);
    expect(persisted.entries[storageKey].presets).toHaveLength(1);
  });

  it("savePresetByName creates a local preset and selects it", () => {
    const { result } = renderHook(() => useBisListsDomain());

    let saveResult: { ok: true } | { ok: false; error: string } = { ok: false, error: "" };
    act(() => {
      saveResult = result.current.savePresetByName(
        ClassName.DeathKnight,
        "Unholy",
        "My list",
        [{ slot: 0, itemIds: [51312] }],
      );
    });

    expect(saveResult).toEqual({ ok: true });
    const selected = result.current.getSelectedPreset(ClassName.DeathKnight, "Unholy");
    expect(selected?.name).toBe("My list");
    expect(selected?.id).toMatch(/^local-/);
    expect(result.current.getBisSlotMapForSpec(ClassName.DeathKnight, "Unholy").get(0)).toEqual([
      51312,
    ]);

    const persisted = readPersistedBisLists();
    expect(persisted.schemaVersion).toBe(BIS_LISTS_SCHEMA_VERSION);
    expect(persisted.entries[storageKey].presets[0].name).toBe("My list");
  });

  it("savePresetByName returns validation errors from duplicate built-in names", () => {
    const { result } = renderHook(() => useBisListsDomain());

    let saveResult: { ok: true } | { ok: false; error: string } = { ok: false, error: "" };
    act(() => {
      saveResult = result.current.savePresetByName(
        ClassName.DeathKnight,
        "Unholy",
        unholyDeathKnightBis.presets[0]!.name,
        [{ slot: 0, itemIds: [51312] }],
      );
    });

    expect(saveResult).toEqual({
      ok: false,
      error: "name-reserved",
    });
    expect(readPersistedBisLists()).toBeNull();
  });

  it("updateSelectedLocalPresetSlots updates the active local preset", () => {
    const { result } = renderHook(() => useBisListsDomain());

    act(() => {
      result.current.savePresetByName(ClassName.DeathKnight, "Unholy", "Editable", [
        { slot: 0, itemIds: [51312] },
      ]);
    });

    act(() => {
      result.current.updateSelectedLocalPresetSlots(ClassName.DeathKnight, "Unholy", [
        { slot: 0, itemIds: [51312] },
        { slot: 1, itemIds: [54581] },
      ]);
    });

    const slotMap = result.current.getBisSlotMapForSpec(ClassName.DeathKnight, "Unholy");
    expect(slotMap.get(1)).toEqual([54581]);
  });

  it("updateSelectedLocalPresetSlots no-ops when the built-in preset is selected", () => {
    const { result } = renderHook(() => useBisListsDomain());

    act(() => {
      result.current.selectPreset(
        ClassName.DeathKnight,
        "Unholy",
        builtInPresetId,
      );
    });

    act(() => {
      result.current.updateSelectedLocalPresetSlots(ClassName.DeathKnight, "Unholy", [
        { slot: 0, itemIds: [1] },
      ]);
    });

    expect(
      result.current.getBisSlotMapForSpec(ClassName.DeathKnight, "Unholy").get(0),
    ).toEqual([51312]);
    expect(readPersistedBisLists().entries[storageKey].presets).toEqual([]);
  });

  it("deleteLocalPreset removes a local preset and falls back to Emity", () => {
    const { result } = renderHook(() => useBisListsDomain());

    act(() => {
      result.current.savePresetByName(ClassName.DeathKnight, "Unholy", "Delete me", [
        { slot: 1, itemIds: [54581] },
      ]);
    });

    const localPresetId = result.current.getSelectedPreset(
      ClassName.DeathKnight,
      "Unholy",
    )!.id;

    act(() => {
      result.current.deleteLocalPreset(ClassName.DeathKnight, "Unholy", localPresetId);
    });

    expect(
      result.current.getPresetsForSpec(ClassName.DeathKnight, "Unholy").some((preset) =>
        preset.id.startsWith("local-"),
      ),
    ).toBe(false);
    expect(result.current.getSelectedPreset(ClassName.DeathKnight, "Unholy")?.id).toBe(
      "emity-dk-unholy-morbidity",
    );
  });

  it("deleteLocalPreset ignores built-in preset ids", () => {
    const { result } = renderHook(() => useBisListsDomain());

    act(() => {
      result.current.deleteLocalPreset(
        ClassName.DeathKnight,
        "Unholy",
        builtInPresetId,
      );
    });

    expect(readPersistedBisLists()).toBeNull();
  });

  it("keeps the latest selection and presets across rapid mutations", () => {
    saveLocalBisListsState({
      schemaVersion: BIS_LISTS_SCHEMA_VERSION,
      entries: {
        [storageKey]: {
          selectedPresetId: "local-first",
          presets: [
            {
              id: "local-first",
              name: "First",
              slots: [{ slot: 0, itemIds: [51312] }],
            },
            {
              id: "local-obsolete",
              name: "Obsolete",
              slots: [{ slot: 2, itemIds: [54581] }],
            },
          ],
        },
      },
    });
    const { result } = renderHook(() => useBisListsDomain());

    act(() => {
      result.current.savePresetByName(ClassName.DeathKnight, "Unholy", "Second", [
        { slot: 1, itemIds: [54581] },
      ]);
      result.current.selectPreset(ClassName.DeathKnight, "Unholy", "local-first");
      result.current.updateSelectedLocalPresetSlots(ClassName.DeathKnight, "Unholy", [
        { slot: 0, itemIds: [51312] },
        { slot: 1, itemIds: [54581] },
      ]);
      result.current.deleteLocalPreset(ClassName.DeathKnight, "Unholy", "local-obsolete");
    });

    expect(result.current.getSelectedPreset(ClassName.DeathKnight, "Unholy")?.id).toBe(
      "local-first",
    );
    expect(result.current.getBisSlotMapForSpec(ClassName.DeathKnight, "Unholy").get(1)).toEqual([
      54581,
    ]);
    expect(
      result.current
        .getPresetsForSpec(ClassName.DeathKnight, "Unholy")
        .filter((preset) => preset.id.startsWith("local-"))
        .map((preset) => preset.name),
    ).toEqual(["First", "Second"]);

    expect(readPersistedBisLists().entries[storageKey].selectedPresetId).toBe(
      "local-first",
    );
    expect(readPersistedBisLists().entries[storageKey].presets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "local-first",
          slots: [
            { slot: 0, itemIds: [51312] },
            { slot: 1, itemIds: [54581] },
          ],
        }),
        expect.objectContaining({ name: "Second" }),
      ]),
    );
    expect(readPersistedBisLists().entries[storageKey].presets).toHaveLength(2);
  });

  it("commits the latest local preset before the domain unmounts", () => {
    const { result, unmount } = renderHook(() => useBisListsDomain());

    act(() => {
      result.current.savePresetByName(ClassName.DeathKnight, "Unholy", "Before close", [
        { slot: 0, itemIds: [51312] },
      ]);
    });
    expect(readPersistedBisLists().entries[storageKey].presets[0].name).toBe("Before close");

    unmount();
    expect(readPersistedBisLists().entries[storageKey].presets[0].name).toBe(
      "Before close",
    );
  });

  it("reports a failed save and clears the error on the next successful write", () => {
    const { result } = renderHook(() => useBisListsDomain());
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });

    act(() => {
      result.current.savePresetByName(ClassName.DeathKnight, "Unholy", "Retry", [
        { slot: 0, itemIds: [51312] },
      ]);
    });
    expect(result.current.storageSaveError).toBe(
      STORAGE_QUOTA_EXCEEDED,
    );

    write.mockRestore();
    act(() => {
      result.current.selectPreset(ClassName.DeathKnight, "Unholy", builtInPresetId);
    });
    expect(result.current.storageSaveError).toBeNull();
    expect(readPersistedBisLists().entries[storageKey].presets[0].name).toBe(
      "Retry",
    );
  });
});
