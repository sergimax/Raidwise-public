import type { CharacterGearItem } from "../../types/character-gear.ts";
import type {
  CharacterRecord,
  CharacterSpecGear,
  CharacterSpecGearUpdate,
} from "../../types/characters.ts";
import { characterSpecGearFormValues } from "../../utils/validate-character.ts";

export type SpecGearSyncBaseline = {
  gearItems: CharacterGearItem[] | undefined;
  gearScoreText: string;
};

export type CharacterSpecGearDraft = {
  spec: string;
  gearScoreText: string;
  gearItems: CharacterGearItem[] | undefined;
  gearLoadedForSpec: string;
  syncBaseline: SpecGearSyncBaseline;
};

export type CharacterEditSpecGearDraft = {
  main: CharacterSpecGearDraft;
  off: CharacterSpecGearDraft;
};

export type CharacterEditSpecGearAction =
  | { type: "spec-changed"; side: "main" | "off"; spec: string }
  | { type: "gear-score-changed"; side: "main" | "off"; value: string }
  | {
      type: "gear-items-changed";
      side: "main" | "off";
      gearItems: CharacterGearItem[] | undefined;
    }
  | { type: "swapped" };

/** Baseline for sync hints when the dialog opens on the stored spec. */
export function initialSpecGearSyncBaseline(
  storedSpecGear: CharacterSpecGear | undefined,
  initialSpec: string,
  initialGearScoreText: string,
): SpecGearSyncBaseline {
  const specMatches =
    initialSpec !== "" && storedSpecGear?.spec === initialSpec;
  return {
    gearItems: specMatches ? storedSpecGear?.gearItems : undefined,
    gearScoreText: initialGearScoreText,
  };
}

/** Spec name the current gear draft belongs to; empty when no gear is loaded. */
export function initialGearLoadedForSpec(
  specGear: CharacterSpecGear | undefined,
): string {
  if (specGear?.gearItems && specGear.gearItems.length > 0) {
    return specGear.spec;
  }
  return "";
}

function initialDraft(
  specGear: CharacterSpecGear | undefined,
  spec: string,
  gearScoreText: string,
): CharacterSpecGearDraft {
  return {
    spec,
    gearScoreText,
    gearItems: specGear?.gearItems,
    gearLoadedForSpec: initialGearLoadedForSpec(specGear),
    syncBaseline: initialSpecGearSyncBaseline(specGear, spec, gearScoreText),
  };
}

export function createCharacterEditSpecGearDraft(
  character: CharacterRecord,
): CharacterEditSpecGearDraft {
  const values = characterSpecGearFormValues(character);
  return {
    main: initialDraft(
      character.mainSpec,
      values.mainSpec,
      values.mainGearScoreText,
    ),
    off: initialDraft(
      character.offSpec,
      values.offSpec,
      values.offGearScoreText,
    ),
  };
}

function updateSide(
  state: CharacterEditSpecGearDraft,
  side: "main" | "off",
  update: (draft: CharacterSpecGearDraft) => CharacterSpecGearDraft,
): CharacterEditSpecGearDraft {
  return side === "main"
    ? { ...state, main: update(state.main) }
    : { ...state, off: update(state.off) };
}

/** Apply one edit while keeping spec, gear ownership, and hint baseline together. */
export function characterEditSpecGearReducer(
  state: CharacterEditSpecGearDraft,
  action: CharacterEditSpecGearAction,
): CharacterEditSpecGearDraft {
  if (action.type === "swapped") {
    return { main: state.off, off: state.main };
  }

  return updateSide(state, action.side, (draft) => {
    switch (action.type) {
      case "spec-changed":
        if (action.spec === draft.spec) return draft;
        return {
          ...draft,
          spec: action.spec,
          gearItems:
            action.spec === draft.gearLoadedForSpec
              ? draft.gearItems
              : undefined,
          gearLoadedForSpec:
            action.spec === draft.gearLoadedForSpec
              ? draft.gearLoadedForSpec
              : "",
          syncBaseline: {
            gearItems: undefined,
            gearScoreText: draft.gearScoreText,
          },
        };
      case "gear-score-changed":
        return { ...draft, gearScoreText: action.value };
      case "gear-items-changed":
        return {
          ...draft,
          gearItems: action.gearItems,
          gearLoadedForSpec:
            action.gearItems && action.gearItems.length > 0 ? draft.spec : "",
        };
    }
  });
}

function gearItemsForSave(
  draft: CharacterSpecGearDraft,
): CharacterGearItem[] | undefined {
  if (
    !draft.spec ||
    !draft.gearItems ||
    draft.gearItems.length === 0 ||
    draft.gearLoadedForSpec !== draft.spec
  ) {
    return undefined;
  }
  return draft.gearItems;
}

function attachGearToSpec(
  specGear: CharacterSpecGear | undefined,
  draft: CharacterSpecGearDraft,
): CharacterSpecGear | undefined {
  if (!specGear) return undefined;
  const gearItems = gearItemsForSave(draft);
  const next: CharacterSpecGear = { spec: specGear.spec };
  if (specGear.gearScore !== undefined) next.gearScore = specGear.gearScore;
  if (gearItems && gearItems.length > 0) next.gearItems = gearItems;
  return next;
}

/** Attach only gear imported for the parsed spec to the save update. */
export function characterSpecGearUpdateFromDraft(
  parsed: Pick<CharacterSpecGearUpdate, "mainSpec" | "offSpec">,
  draft: CharacterEditSpecGearDraft,
): Pick<CharacterSpecGearUpdate, "mainSpec" | "offSpec"> {
  return {
    mainSpec: attachGearToSpec(parsed.mainSpec, draft.main),
    offSpec: attachGearToSpec(parsed.offSpec, draft.off),
  };
}
