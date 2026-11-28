import { describe, expect, it } from "vitest";
import { ClassName } from "../types/characters.ts";
import { unholyDeathKnightBis } from "../data/bis-presets/unholy-death-knight.ts";
import { specBisStorageKey } from "./bis-preset-policy.ts";
import {
  buildBisSlotMap,
  confirmBisSlotItemsText,
  parseBisSlotItemId,
  resolveBisSlotMap,
  resolveItemNamesToIds,
  validateBisSlotItemsText,
} from "./bis-lists.ts";

describe("buildBisSlotMap", () => {
  it("maps preset slots to item id lists", () => {
    const slotMap = buildBisSlotMap(unholyDeathKnightBis.presets[0]);
    expect(slotMap.get(1)).toContain(54581);
    expect(slotMap.get(14)).toContain(49623);
    expect(slotMap.get(16)).toBeUndefined();
  });
});

describe("resolveItemNamesToIds", () => {
  it("resolves English item names and alternatives", () => {
    const resolved = resolveItemNamesToIds(
      "Sigil of the Hanged Man / Sigil of Virulence",
    );
    expect(resolved.unknownNames).toEqual([]);
    expect(resolved.itemIds).toEqual([50459, 47673]);
  });

  it("resolves item ids with or without a hash prefix", () => {
    const resolved = resolveItemNamesToIds("51312 / #54581");
    expect(resolved.unknownNames).toEqual([]);
    expect(resolved.itemIds).toEqual([51312, 54581]);
  });

  it("reports unknown segments that are neither names nor ids", () => {
    const resolved = resolveItemNamesToIds("Not A Real Item / #");
    expect(resolved.itemIds).toEqual([]);
    expect(resolved.unknownNames).toEqual(["Not A Real Item", "#"]);
  });
});

describe("parseBisSlotItemId", () => {
  it("parses numeric and hash-prefixed ids", () => {
    expect(parseBisSlotItemId("51312")).toBe(51312);
    expect(parseBisSlotItemId(" #51312 ")).toBe(51312);
    expect(parseBisSlotItemId("Penumbra Pendant")).toBeUndefined();
  });
});

describe("resolveBisSlotMap", () => {
  it("uses the active local preset for upgrade hints", () => {
    const storageKey = specBisStorageKey(ClassName.DeathKnight, "Unholy");
    const customNeckItemId = 50647;
    const slotMap = resolveBisSlotMap(ClassName.DeathKnight, "Unholy", {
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

    expect(slotMap.get(1)).toEqual([customNeckItemId]);
    expect(slotMap.get(1)).not.toEqual([54581]);
  });
});

describe("validateBisSlotItemsText", () => {
  it("accepts items that match the gear slot", () => {
    const validated = validateBisSlotItemsText(0, "51312", "strict");
    expect(validated.error).toBeUndefined();
    expect(validated.itemIds).toEqual([51312]);
  });

  it("rejects items placed in the wrong gear slot", () => {
    const validated = validateBisSlotItemsText(
      0,
      "Sanctified Scourgelord Handguards",
      "strict",
    );
    expect(validated.itemIds).toEqual([]);
    expect(validated.error).toContain("Hands");
    expect(validated.error).toContain("Head");
  });

  it("validates complete ids while typing without waiting for blur", () => {
    const validated = validateBisSlotItemsText(0, "51132", "partial");
    expect(validated.error).toContain("Hands");
  });

  it("does not flag incomplete name segments while typing", () => {
    const validated = validateBisSlotItemsText(0, "Sanctified Scour", "partial");
    expect(validated.error).toBeUndefined();
  });

  it("reports unknown items on strict validation", () => {
    const validated = validateBisSlotItemsText(0, "Not A Real Item", "strict");
    expect(validated.error).toContain("Unknown item");
  });
});

describe("confirmBisSlotItemsText", () => {
  it("formats confirmed ids to canonical item names", () => {
    const confirmed = confirmBisSlotItemsText(0, "51312");
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) {
      return;
    }
    expect(confirmed.itemIds).toEqual([51312]);
    expect(confirmed.itemsText).toBe("Sanctified Scourgelord Helmet");
  });

  it("returns validation errors without confirming", () => {
    const confirmed = confirmBisSlotItemsText(0, "51132");
    expect(confirmed.ok).toBe(false);
    if (confirmed.ok) {
      return;
    }
    expect(confirmed.error).toContain("Hands");
  });
});
