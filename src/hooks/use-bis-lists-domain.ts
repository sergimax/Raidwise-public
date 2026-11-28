import { useCallback, useMemo, useState } from "react";
import type { ClassName } from "../types/characters.ts";
import type { BisListSlot, LocalBisListsState } from "../types/bis-lists.ts";
import { loadLocalBisListsState, parseLocalBisListsState } from "../storage/bis-lists/index.ts";
import { BIS_LISTS_STORAGE_KEYS } from "../storage/bis-lists/constants.ts";
import { browserLocalSaveAdapter } from "../storage/browser-local-save-adapter.ts";
import { loadWorkingSave } from "../storage/local-save-lifecycle.ts";
import { useLocalSave } from "./use-local-save.ts";
import { generateUUID } from "../uuid.ts";
import {
  countLocalBisPresets,
  getMergedPresetsForSpec,
  getSelectedPresetForSpec,
  specBisStorageKey,
  type BisPresetNameError,
  transitionBisPresetPolicy,
} from "../utils/bis-preset-policy.ts";
import {
  resolveBisSlotMap,
  type BisSlotMap,
} from "../utils/bis-lists.ts";

/**
 * BiS presets domain: built-in + local lists, selection, and slot maps.
 * Mutations must go through functional updates (`applyLocalUpdate` /
 * `setLocalState(prev => …)`) so rapid select/save/delete cannot clobber each other.
 * Persistence follows committed edits.
 */
export function useBisListsDomain() {
  const [initialLoad] = useState(() => loadWorkingSave(
    BIS_LISTS_STORAGE_KEYS,
    loadLocalBisListsState(),
    parseLocalBisListsState,
    browserLocalSaveAdapter,
  ));
  const [localState, setLocalState] = useState(initialLoad.state);
  const storage = useLocalSave(BIS_LISTS_STORAGE_KEYS, initialLoad, localState, JSON.stringify);

  /** Prefer this over reading `localState` inside mutation callbacks. */
  const applyLocalUpdate = useCallback(
    (updater: (previous: LocalBisListsState) => LocalBisListsState) => {
      setLocalState(updater);
    },
    [],
  );

  const getPresetsForSpec = useCallback(
    (className: ClassName, spec: string) =>
      getMergedPresetsForSpec(className, spec, localState),
    [localState],
  );

  const getSelectedPreset = useCallback(
    (className: ClassName, spec: string) =>
      getSelectedPresetForSpec(className, spec, localState),
    [localState],
  );

  /** Rebuild cache when local BiS state changes; reuse Maps across cell evaluations. */
  const bisSlotMapCache = useMemo(() => {
    const cache = new Map<string, BisSlotMap>();
    return {
      get(className: ClassName, spec: string): BisSlotMap {
        const storageKey = specBisStorageKey(className, spec);
        const cached = cache.get(storageKey);
        if (cached) {
          return cached;
        }
        const resolved = resolveBisSlotMap(className, spec, localState);
        cache.set(storageKey, resolved);
        return resolved;
      },
    };
  }, [localState]);

  const getBisSlotMapForSpec = useCallback(
    (className: ClassName, spec: string): BisSlotMap =>
      bisSlotMapCache.get(className, spec),
    [bisSlotMapCache],
  );

  const selectPreset = useCallback(
    (className: ClassName, spec: string, presetId: string) => {
      applyLocalUpdate((previous) =>
        transitionBisPresetPolicy(previous, {
          type: "select",
          className,
          spec,
          presetId,
        }).state,
      );
    },
    [applyLocalUpdate],
  );

  const savePresetByName = useCallback(
    (
      className: ClassName,
      spec: string,
      name: string,
      slots: BisListSlot[],
    ): { ok: true } | { ok: false; error: BisPresetNameError } => {
      const command = {
        type: "save" as const,
        className,
        spec,
        name,
        slots,
        newPresetId: `local-${generateUUID()}`,
      };
      const preview = transitionBisPresetPolicy(localState, command);
      if (!preview.result.ok) {
        return preview.result;
      }

      applyLocalUpdate((previous) =>
        transitionBisPresetPolicy(previous, command).state,
      );

      return preview.result;
    },
    [applyLocalUpdate, localState],
  );

  const deleteLocalPreset = useCallback(
    (className: ClassName, spec: string, presetId: string) => {
      applyLocalUpdate((previous) =>
        transitionBisPresetPolicy(previous, {
          type: "delete",
          className,
          spec,
          presetId,
        }).state,
      );
    },
    [applyLocalUpdate],
  );

  const updateSelectedLocalPresetSlots = useCallback(
    (className: ClassName, spec: string, slots: BisListSlot[]) => {
      applyLocalUpdate((previous) =>
        transitionBisPresetPolicy(previous, {
          type: "update-slots",
          className,
          spec,
          slots,
        }).state,
      );
    },
    [applyLocalUpdate],
  );

  const clearAllLocalPresets = useCallback(() => {
    applyLocalUpdate((previous) =>
      transitionBisPresetPolicy(previous, { type: "clear-local" }).state,
    );
  }, [applyLocalUpdate]);

  const hasAnyLocalBisPresets = useMemo(
    () => countLocalBisPresets(localState) > 0,
    [localState],
  );

  return useMemo(
    () => ({
      getPresetsForSpec,
      getSelectedPreset,
      getBisSlotMapForSpec,
      selectPreset,
      savePresetByName,
      deleteLocalPreset,
      updateSelectedLocalPresetSlots,
      clearAllLocalPresets,
      hasAnyLocalBisPresets,
      ...storage,
    }),
    [
      clearAllLocalPresets,
      deleteLocalPreset,
      getBisSlotMapForSpec,
      getPresetsForSpec,
      getSelectedPreset,
      hasAnyLocalBisPresets,
      savePresetByName,
      selectPreset,
      storage,
      updateSelectedLocalPresetSlots,
    ],
  );
}

export type BisListsDomain = ReturnType<typeof useBisListsDomain>;
