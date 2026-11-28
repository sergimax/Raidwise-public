import { describe, expect, it } from "vitest";
import { ClassName } from "../types/characters.ts";
import { BuiltInBisPresets } from "../data/bis-presets/index.ts";
import { unholyDeathKnightBis } from "../data/bis-presets/unholy-death-knight.ts";
import {
  compareBuiltInBisPresets,
  countLocalBisPresets,
  getMergedPresetsForSpec,
  getSelectedPresetForSpec,
  isLocalBisPreset,
  specBisStorageKey,
  transitionBisPresetPolicy,
} from "./bis-preset-policy.ts";

describe("compareBuiltInBisPresets / getMergedPresetsForSpec", () => {
  it("orders Emity first, then Kingdom, Titans, and other presets by name", () => {
    const ordered = [
      { id: "emity-dk-frost-strength", name: "Emity · Strength", slots: [] },
      { id: "emity-dk-frost-arp", name: "Emity · Armor penetration", slots: [] },
      { id: "zzz-guide", name: "Z Guide", slots: [] },
      { id: "titans", name: "Titans", slots: [] },
      { id: "kingdom-with-variants", name: "Kingdom. With variants", slots: [] },
      { id: "aaa-guide", name: "A Guide", slots: [] },
    ].sort(compareBuiltInBisPresets);

    expect(ordered.map((preset) => preset.id)).toEqual([
      "emity-dk-frost-arp",
      "emity-dk-frost-strength",
      "kingdom-with-variants",
      "titans",
      "aaa-guide",
      "zzz-guide",
    ]);
  });

  it("exposes all 41 Emity builds across 28 specializations", () => {
    const specs = BuiltInBisPresets.map(({ presets }) =>
      presets.filter(({ id }) => id.startsWith("emity-")),
    ).filter((presets) => presets.length > 0);
    const ids = specs.flat().map(({ id }) => id);

    expect(specs).toHaveLength(28);
    expect(ids).toHaveLength(41);
    expect(new Set(ids).size).toBe(41);
  });

  it("places Emity first for every specialization where it is available", () => {
    for (const { className, spec, presets } of BuiltInBisPresets) {
      if (!presets.some(({ id }) => id.startsWith("emity-"))) continue;
      const merged = getMergedPresetsForSpec(className, spec, {
        schemaVersion: 1,
        entries: {},
      });
      expect(merged[0]?.id).toMatch(/^emity-/);
    }
  });

  it("keeps Kingdom and Titans after Emity for Unholy DK merged presets", () => {
    const presets = getMergedPresetsForSpec(ClassName.DeathKnight, "Unholy", {
      schemaVersion: 1,
      entries: {},
    });
    expect(presets[0]?.id).toMatch(/^emity-/);
    expect(presets.some((preset) => preset.id === "titans")).toBe(true);
  });
});

describe("getSelectedPresetForSpec", () => {
  it("uses the saved preset id when present", () => {
    const storageKey = specBisStorageKey(ClassName.DeathKnight, "Unholy");
    const selected = getSelectedPresetForSpec(ClassName.DeathKnight, "Unholy", {
      schemaVersion: 1,
      entries: {
        [storageKey]: {
          selectedPresetId: "warmane-drakantas-udk-str",
          presets: [],
        },
      },
    });

    expect(selected?.id).toBe("warmane-drakantas-udk-str");
    expect(selected?.slots.some((slot) => slot.itemIds.includes(54581))).toBe(
      true,
    );
  });

  it("returns a selected local preset instead of the built-in default", () => {
    const storageKey = specBisStorageKey(ClassName.DeathKnight, "Unholy");
    const customNeckItemId = 50647;
    const selected = getSelectedPresetForSpec(ClassName.DeathKnight, "Unholy", {
      schemaVersion: 1,
      entries: {
        [storageKey]: {
          selectedPresetId: "local-42",
          presets: [
            {
              id: "local-42",
              name: "q with bryn",
              slots: [{ slot: 1, itemIds: [customNeckItemId] }],
            },
          ],
        },
      },
    });

    expect(selected?.id).toBe("local-42");
    expect(selected?.name).toBe("q with bryn");
    expect(selected?.slots).toEqual([{ slot: 1, itemIds: [customNeckItemId] }]);
  });

  it("falls back from a stale saved id without changing stored state", () => {
    const storageKey = specBisStorageKey(ClassName.DeathKnight, "Unholy");
    const state = {
      schemaVersion: 1 as const,
      entries: { [storageKey]: { selectedPresetId: "removed-id", presets: [] } },
    };
    expect(getSelectedPresetForSpec(ClassName.DeathKnight, "Unholy", state)?.id).toMatch(/^emity-/);
    expect(state.entries[storageKey]?.selectedPresetId).toBe("removed-id");
  });
});

describe("isLocalBisPreset", () => {
  it("identifies local presets by id prefix", () => {
    expect(isLocalBisPreset({ id: "local-1", name: "Mine", slots: [] })).toBe(
      true,
    );
    expect(isLocalBisPreset(unholyDeathKnightBis.presets[0])).toBe(false);
  });
});

describe("countLocalBisPresets / clearAllLocalBisPresets", () => {
  const localState = {
    schemaVersion: 1 as const,
    entries: {
      "Death Knight|Unholy": {
        selectedPresetId: "local-1",
        presets: [
          { id: "local-1", name: "Mine", slots: [] },
          { id: "local-2", name: "Alt", slots: [] },
        ],
      },
      "Mage|Fire": {
        selectedPresetId: "default",
        presets: [{ id: "local-fire", name: "Fire custom", slots: [] }],
      },
    },
  };

  it("counts local presets across specs", () => {
    expect(countLocalBisPresets(localState)).toBe(3);
  });

  it("removes all local presets and drops emptied buckets", () => {
    const cleared = transitionBisPresetPolicy(localState, { type: "clear-local" }).state;
    expect(countLocalBisPresets(cleared)).toBe(0);
    expect(cleared.entries).toEqual({});
  });

  it("keeps built-in selection entries that have no local presets", () => {
    const withBuiltinOnly = {
      schemaVersion: 1 as const,
      entries: {
        "Mage|Frost": {
          selectedPresetId: "community-1",
          presets: [],
        },
      },
    };
    expect(transitionBisPresetPolicy(withBuiltinOnly, { type: "clear-local" }).state).toBe(withBuiltinOnly);
  });
});

describe("transitionBisPresetPolicy", () => {
  const baseState = {
    schemaVersion: 1 as const,
    entries: {
      [specBisStorageKey(ClassName.DeathKnight, "Unholy")]: {
        selectedPresetId: "local-custom",
        presets: [{ id: "local-custom", name: "Custom", slots: [] }],
      },
    },
  };

  it("selects only a known preset", () => {
    const selected = transitionBisPresetPolicy(baseState, {
      type: "select", className: ClassName.DeathKnight, spec: "Unholy", presetId: "titans",
    }).state;
    expect(selected.entries[specBisStorageKey(ClassName.DeathKnight, "Unholy")]?.selectedPresetId).toBe("titans");
    expect(transitionBisPresetPolicy(baseState, {
      type: "select", className: ClassName.DeathKnight, spec: "Unholy", presetId: "missing",
    }).state).toBe(baseState);
  });

  it("saves new and same-name presets, returning validation errors", () => {
    const command = {
      type: "save" as const, className: ClassName.DeathKnight, spec: "Unholy",
      name: "  custom  ", slots: [{ slot: 1, itemIds: [54581] }], newPresetId: "local-new",
    };
    const updated = transitionBisPresetPolicy(baseState, command);
    expect(updated.result).toEqual({ ok: true });
    expect(updated.state.entries[specBisStorageKey(ClassName.DeathKnight, "Unholy")]?.selectedPresetId).toBe("local-custom");
    expect(updated.state.entries[specBisStorageKey(ClassName.DeathKnight, "Unholy")]?.presets[0]?.name).toBe("Custom");
    expect(updated.state.entries[specBisStorageKey(ClassName.DeathKnight, "Unholy")]?.presets[0]?.slots).toEqual(command.slots);
    expect(transitionBisPresetPolicy(baseState, { ...command, name: " " }).result).toEqual({ ok: false, error: "name-required" });
    expect(transitionBisPresetPolicy(baseState, { ...command, name: unholyDeathKnightBis.presets[0]!.name }).result).toEqual({ ok: false, error: "name-reserved" });
  });

  it("deletes local presets and selects the first ordered built-in", () => {
    const result = transitionBisPresetPolicy(baseState, {
      type: "delete", className: ClassName.DeathKnight, spec: "Unholy", presetId: "local-custom",
    }).state;
    expect(result.entries[specBisStorageKey(ClassName.DeathKnight, "Unholy")]?.selectedPresetId).toMatch(/^emity-/);
    expect(transitionBisPresetPolicy(baseState, {
      type: "delete", className: ClassName.DeathKnight, spec: "Unholy", presetId: "titans",
    }).state).toBe(baseState);
  });

  it("updates slots for the selected local preset", () => {
    const result = transitionBisPresetPolicy(baseState, {
      type: "update-slots", className: ClassName.DeathKnight, spec: "Unholy", slots: [{ slot: 2, itemIds: [50647] }],
    }).state;
    expect(result.entries[specBisStorageKey(ClassName.DeathKnight, "Unholy")]?.presets[0]?.slots).toEqual([{ slot: 2, itemIds: [50647] }]);
  });
});
