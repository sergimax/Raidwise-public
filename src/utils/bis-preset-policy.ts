import {
  findBuiltInSpecBis,
  getBuiltInPresetsForSpec,
} from "../data/bis-presets/index.ts";
import type { ClassName } from "../types/characters.ts";
import type {
  BisListPreset,
  BisListSlot,
  LocalBisListsState,
  LocalSpecBisEntry,
} from "../types/bis-lists.ts";

const KINGDOM_PRESET_ID = "kingdom-with-variants";
const TITANS_PRESET_ID = "titans";

export type BisPresetNameError = "name-required" | "name-reserved";

export type SaveLocalBisPresetResult =
  | { ok: true }
  | { ok: false; error: BisPresetNameError };

type SavePresetCommand = {
  type: "save";
  className: ClassName;
  spec: string;
  name: string;
  slots: BisListSlot[];
  newPresetId: string;
};

type BisPresetPolicyCommand =
  | { type: "select"; className: ClassName; spec: string; presetId: string }
  | SavePresetCommand
  | { type: "delete"; className: ClassName; spec: string; presetId: string }
  | { type: "update-slots"; className: ClassName; spec: string; slots: BisListSlot[] }
  | { type: "clear-local" };

type BisPresetPolicyState = { state: LocalBisListsState };
type SavePresetPolicyState = BisPresetPolicyState & { result: SaveLocalBisPresetResult };

/** Keep Emity, Kingdom, and Titans ahead of other built-in preset groups. */
export function compareBuiltInBisPresets(
  left: BisListPreset,
  right: BisListPreset,
): number {
  const leftIsEmity = left.id.startsWith("emity-");
  const rightIsEmity = right.id.startsWith("emity-");
  if (leftIsEmity !== rightIsEmity) return leftIsEmity ? -1 : 1;
  if (left.id === KINGDOM_PRESET_ID) return -1;
  if (right.id === KINGDOM_PRESET_ID) return 1;
  if (left.id === TITANS_PRESET_ID) return -1;
  if (right.id === TITANS_PRESET_ID) return 1;
  return left.name.localeCompare(right.name);
}

export function specBisStorageKey(className: ClassName, spec: string): string {
  return `${className}|${spec}`;
}

export function getMergedPresetsForSpec(
  className: ClassName,
  spec: string,
  localState: LocalBisListsState,
): BisListPreset[] {
  const localEntry = localState.entries[specBisStorageKey(className, spec)];
  const builtInPresets = [...getBuiltInPresetsForSpec(className, spec)].sort(
    compareBuiltInBisPresets,
  );
  if (!localEntry) return builtInPresets;

  const builtInIds = new Set(builtInPresets.map((preset) => preset.id));
  const localOnlyPresets = localEntry.presets.filter(
    (preset) => !builtInIds.has(preset.id),
  );
  return [...builtInPresets, ...localOnlyPresets];
}

export function getSelectedPresetForSpec(
  className: ClassName,
  spec: string,
  localState: LocalBisListsState,
): BisListPreset | undefined {
  const presets = getMergedPresetsForSpec(className, spec, localState);
  if (presets.length === 0) return undefined;
  const selectedPresetId =
    localState.entries[specBisStorageKey(className, spec)]?.selectedPresetId;
  return presets.find((preset) => preset.id === selectedPresetId) ?? presets[0];
}

export function hasBuiltInBisForSpec(className: ClassName, spec: string): boolean {
  return findBuiltInSpecBis(className, spec) !== undefined;
}

export function isLocalBisPreset(preset: BisListPreset): boolean {
  return preset.id.startsWith("local-");
}

function getLocalPresetsForSpec(
  localState: LocalBisListsState,
  className: ClassName,
  spec: string,
): BisListPreset[] {
  const localEntry = localState.entries[specBisStorageKey(className, spec)];
  return localEntry?.presets.filter(isLocalBisPreset) ?? [];
}

export function countLocalBisPresets(localState: LocalBisListsState): number {
  return Object.values(localState.entries).reduce(
    (count, entry) => count + entry.presets.filter(isLocalBisPreset).length,
    0,
  );
}

function upsertLocalSpecEntry(
  localState: LocalBisListsState,
  className: ClassName,
  spec: string,
  entry: LocalSpecBisEntry,
): LocalBisListsState {
  const storageKey = specBisStorageKey(className, spec);
  return {
    ...localState,
    entries: {
      ...localState.entries,
      [storageKey]: entry,
    },
  };
}

function resolveSaveLocalPresetByName(
  localPresets: readonly BisListPreset[],
  builtInPresets: readonly BisListPreset[],
  name: string,
  slots: BisListSlot[],
  newPresetId: string,
): { preset: BisListPreset; presets: BisListPreset[] } | { error: BisPresetNameError } {
  const trimmedName = name.trim();
  if (!trimmedName) return { error: "name-required" };

  const normalizedName = trimmedName.toLowerCase();
  if (builtInPresets.some((preset) => preset.name.toLowerCase() === normalizedName)) {
    return { error: "name-reserved" };
  }

  const existingPreset = localPresets.find(
    (preset) => preset.name.toLowerCase() === normalizedName,
  );
  if (existingPreset) {
    const preset: BisListPreset = { ...existingPreset, slots };
    return {
      preset,
      presets: localPresets.map((entry) =>
        entry.id === existingPreset.id ? preset : entry,
      ),
    };
  }

  const preset: BisListPreset = { id: newPresetId, name: trimmedName, slots };
  return { preset, presets: [...localPresets, preset] };
}

function clearAllLocalBisPresets(localState: LocalBisListsState): LocalBisListsState {
  let changed = false;
  const nextEntries: LocalBisListsState["entries"] = {};

  for (const [storageKey, entry] of Object.entries(localState.entries)) {
    const nextPresets = entry.presets.filter((preset) => !isLocalBisPreset(preset));
    const removedLocal = nextPresets.length !== entry.presets.length;
    const selectedWasLocal = entry.selectedPresetId.startsWith("local-");

    if (!removedLocal && !selectedWasLocal) {
      nextEntries[storageKey] = entry;
      continue;
    }

    changed = true;
    const nextSelectedPresetId = selectedWasLocal
      ? (nextPresets[0]?.id ?? "default")
      : entry.selectedPresetId;

    if (
      nextPresets.length === 0 &&
      (selectedWasLocal || nextSelectedPresetId === "default")
    ) {
      continue;
    }

    nextEntries[storageKey] = {
      selectedPresetId: nextSelectedPresetId,
      presets: nextPresets,
    };
  }

  return changed
    ? { schemaVersion: localState.schemaVersion, entries: nextEntries }
    : localState;
}

export function transitionBisPresetPolicy(
  localState: LocalBisListsState,
  command: SavePresetCommand,
): SavePresetPolicyState;
export function transitionBisPresetPolicy(
  localState: LocalBisListsState,
  command: Exclude<BisPresetPolicyCommand, SavePresetCommand>,
): BisPresetPolicyState;
export function transitionBisPresetPolicy(
  localState: LocalBisListsState,
  command: BisPresetPolicyCommand,
): BisPresetPolicyState | SavePresetPolicyState {
  switch (command.type) {
    case "select": {
      const presets = getMergedPresetsForSpec(command.className, command.spec, localState);
      if (!presets.some((preset) => preset.id === command.presetId)) {
        return { state: localState };
      }
      return {
        state: upsertLocalSpecEntry(localState, command.className, command.spec, {
          selectedPresetId: command.presetId,
          presets: getLocalPresetsForSpec(localState, command.className, command.spec),
        }),
      };
    }
    case "save": {
      const resolved = resolveSaveLocalPresetByName(
        getLocalPresetsForSpec(localState, command.className, command.spec),
        getBuiltInPresetsForSpec(command.className, command.spec),
        command.name,
        command.slots,
        command.newPresetId,
      );
      if ("error" in resolved) {
        return { state: localState, result: { ok: false, error: resolved.error } };
      }
      return {
        state: upsertLocalSpecEntry(localState, command.className, command.spec, {
          selectedPresetId: resolved.preset.id,
          presets: resolved.presets,
        }),
        result: { ok: true },
      };
    }
    case "delete": {
      if (!command.presetId.startsWith("local-")) return { state: localState };
      const storageKey = specBisStorageKey(command.className, command.spec);
      const existingEntry = localState.entries[storageKey];
      if (!existingEntry) return { state: localState };

      const nextLocalPresets = existingEntry.presets.filter(
        (preset) => preset.id !== command.presetId,
      );
      const builtInPresets = [...getBuiltInPresetsForSpec(command.className, command.spec)]
        .sort(compareBuiltInBisPresets);
      const wasSelected = existingEntry.selectedPresetId === command.presetId;
      const nextSelectedPresetId = wasSelected
        ? (builtInPresets[0]?.id ?? nextLocalPresets[0]?.id ?? "default")
        : existingEntry.selectedPresetId;
      return {
        state: upsertLocalSpecEntry(localState, command.className, command.spec, {
          selectedPresetId: nextSelectedPresetId,
          presets: nextLocalPresets,
        }),
      };
    }
    case "update-slots": {
      const storageKey = specBisStorageKey(command.className, command.spec);
      const existingEntry = localState.entries[storageKey];
      if (!existingEntry) return { state: localState };
      const selectedPreset = getSelectedPresetForSpec(
        command.className,
        command.spec,
        localState,
      );
      if (!selectedPreset || !isLocalBisPreset(selectedPreset)) {
        return { state: localState };
      }
      const updatedPresets = existingEntry.presets.map((preset) =>
        preset.id === selectedPreset.id ? { ...preset, slots: command.slots } : preset,
      );
      return {
        state: upsertLocalSpecEntry(localState, command.className, command.spec, {
          selectedPresetId: existingEntry.selectedPresetId,
          presets: updatedPresets,
        }),
      };
    }
    case "clear-local":
      return { state: clearAllLocalBisPresets(localState) };
  }
}
