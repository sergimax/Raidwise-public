import { describe, expect, it } from "vitest";
import { createTestCharacter } from "../../test/fixtures.ts";
import { getSpecGearSyncHints } from "../../utils/character-spec-gear-sync-hints.ts";
import {
  characterEditSpecGearReducer,
  characterSpecGearUpdateFromDraft,
  createCharacterEditSpecGearDraft,
} from "./character-edit-spec-gear.ts";

const frostGear = [{ slot: 0, id: 51225 }];
const fireGear = [{ slot: 1, id: 50452 }];

describe("characterEditSpecGearReducer", () => {
  it("initializes both spec gear drafts with their stored gear and sync baselines", () => {
    const draft = createCharacterEditSpecGearDraft(
      createTestCharacter({
        mainSpec: { spec: "Frost", gearScore: 6600, gearItems: frostGear },
        offSpec: { spec: "Fire", gearScore: 6400, gearItems: fireGear },
      }),
    );

    expect(draft.main).toEqual({
      spec: "Frost",
      gearScoreText: "6600",
      gearItems: frostGear,
      gearLoadedForSpec: "Frost",
      syncBaseline: { gearItems: frostGear, gearScoreText: "6600" },
    });
    expect(draft.off).toEqual({
      spec: "Fire",
      gearScoreText: "6400",
      gearItems: fireGear,
      gearLoadedForSpec: "Fire",
      syncBaseline: { gearItems: fireGear, gearScoreText: "6400" },
    });
  });

  it("clears imported gear on spec change and does not restore it when switching back", () => {
    const initial = createCharacterEditSpecGearDraft(
      createTestCharacter({
        mainSpec: { spec: "Arms", gearScore: 6600, gearItems: frostGear },
      }),
    );
    const changed = characterEditSpecGearReducer(initial, {
      type: "spec-changed",
      side: "main",
      spec: "Fury",
    });
    const switchedBack = characterEditSpecGearReducer(changed, {
      type: "spec-changed",
      side: "main",
      spec: "Arms",
    });

    expect(changed.main).toMatchObject({
      spec: "Fury",
      gearItems: undefined,
      gearLoadedForSpec: "",
      syncBaseline: { gearItems: undefined, gearScoreText: "6600" },
    });
    expect(switchedBack.main).toMatchObject({
      spec: "Arms",
      gearItems: undefined,
      gearLoadedForSpec: "",
    });
    expect(
      getSpecGearSyncHints({
        spec: switchedBack.main.spec,
        initialGearScoreText: switchedBack.main.syncBaseline.gearScoreText,
        gearScoreText: switchedBack.main.gearScoreText,
        initialGearItems: switchedBack.main.syncBaseline.gearItems,
        currentGearItems: switchedBack.main.gearItems,
      }),
    ).toEqual({ suggestImportGear: false, suggestUpdateGearScore: false });
  });

  it("marks imported gear for the current spec and clears the marker with the gear", () => {
    const initial = createCharacterEditSpecGearDraft(
      createTestCharacter({ mainSpec: { spec: "Elemental" } }),
    );
    const imported = characterEditSpecGearReducer(initial, {
      type: "gear-items-changed",
      side: "main",
      gearItems: frostGear,
    });
    const cleared = characterEditSpecGearReducer(imported, {
      type: "gear-items-changed",
      side: "main",
      gearItems: undefined,
    });

    expect(imported.main).toMatchObject({
      gearItems: frostGear,
      gearLoadedForSpec: "Elemental",
    });
    expect(cleared.main).toMatchObject({
      gearItems: undefined,
      gearLoadedForSpec: "",
    });
  });

  it("swaps unsaved values, gear ownership markers, and sync baselines together", () => {
    const initial = createCharacterEditSpecGearDraft(
      createTestCharacter({
        mainSpec: { spec: "Arms", gearScore: 6600, gearItems: frostGear },
        offSpec: { spec: "Fury", gearScore: 6400, gearItems: fireGear },
      }),
    );
    const edited = characterEditSpecGearReducer(initial, {
      type: "gear-score-changed",
      side: "main",
      value: "6700",
    });
    const swapped = characterEditSpecGearReducer(edited, { type: "swapped" });

    expect(swapped.main).toEqual(edited.off);
    expect(swapped.off).toEqual(edited.main);
  });
});

describe("characterSpecGearUpdateFromDraft", () => {
  it("attaches gear only when its loaded spec matches the parsed spec", () => {
    const draft = createCharacterEditSpecGearDraft(
      createTestCharacter({
        mainSpec: { spec: "Arms", gearItems: frostGear },
        offSpec: { spec: "Restoration", gearItems: fireGear },
      }),
    );
    const staleGear = characterEditSpecGearReducer(draft, {
      type: "spec-changed",
      side: "main",
      spec: "Fury",
    });

    expect(
      characterSpecGearUpdateFromDraft(
        {
          mainSpec: { spec: "Fury", gearScore: 6500 },
          offSpec: { spec: "Restoration", gearScore: 6200 },
        },
        staleGear,
      ),
    ).toEqual({
      mainSpec: { spec: "Fury", gearScore: 6500 },
      offSpec: { spec: "Restoration", gearScore: 6200, gearItems: fireGear },
    });
  });

  it("omits both spec assignments when parsing leaves them empty", () => {
    const draft = createCharacterEditSpecGearDraft(createTestCharacter());

    expect(
      characterSpecGearUpdateFromDraft(
        { mainSpec: undefined, offSpec: undefined },
        draft,
      ),
    ).toEqual({ mainSpec: undefined, offSpec: undefined });
  });
});
