import SwapHorizIcon from "@mui/icons-material/SwapHoriz";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import type { SubmitEvent } from "react";
import { useCallback, useReducer, useState, useEffect } from "react";
import type { CharacterGearItem } from "../../types/character-gear.ts";
import type { CharacterRecord, CharacterSpecGearUpdate } from "../../types/characters.ts";
import { useTranslation } from "../../i18n/use-translation.ts";
import { parseCharacterSpecGearFields } from "../../utils/validate-character.ts";
import { characterNameDisplaySx, formatCharacterDisplayName } from "../../utils/character-display.ts";
import { hideExternalWowTooltips } from "../../utils/hide-external-wow-tooltips.ts";
import { ClassOptionLabel } from "../class-option-label/index.tsx";
import { FormErrorMessage } from "../form-error-message/index.tsx";
import { CharacterAlsoOwnedGearSection } from "./character-also-owned-gear-section.tsx";
import { CharacterSpecGearColumn } from "./character-spec-gear-column.tsx";
import { CharacterTableOrderControl } from "./character-table-order-section.tsx";
import {
  characterEditSpecGearReducer,
  characterSpecGearUpdateFromDraft,
  createCharacterEditSpecGearDraft,
} from "./character-edit-spec-gear.ts";

type CharacterEditDialogProps = {
  character: CharacterRecord | null;
  characters: CharacterRecord[];
  onClose: () => void;
  onSave: (characterId: string, specGear: CharacterSpecGearUpdate) => void;
  onMoveCharacter: (characterId: string, direction: -1 | 1) => void;
};

type CharacterEditDialogContentProps = {
  character: CharacterRecord;
  characters: CharacterRecord[];
  onClose: () => void;
  onSave: (characterId: string, specGear: CharacterSpecGearUpdate) => void;
  onMoveCharacter: (characterId: string, direction: -1 | 1) => void;
};

function CharacterEditDialogContent({
  character,
  characters,
  onClose,
  onSave,
  onMoveCharacter,
}: CharacterEditDialogContentProps) {
  const { t, locale } = useTranslation();
  const [specGearDraft, dispatchSpecGear] = useReducer(
    characterEditSpecGearReducer,
    character,
    createCharacterEditSpecGearDraft,
  );
  const { main: mainSpecGear, off: offSpecGear } = specGearDraft;
  const [alsoOwnedItemIds, setAlsoOwnedItemIds] = useState<number[]>(
    () => character.alsoOwnedItemIds ?? [],
  );
  const [error, setError] = useState("");
  const [specsSwapped, setSpecsSwapped] = useState(false);

  useEffect(() => () => hideExternalWowTooltips(), []);

  const swapSpecs = () => {
    dispatchSpecGear({ type: "swapped" });
    setSpecsSwapped((previous) => !previous);
    setError("");
  };

  const handleMainSpecChange = useCallback((value: string) => {
    dispatchSpecGear({ type: "spec-changed", side: "main", spec: value });
    setError("");
  }, []);

  const handleOffSpecChange = useCallback((value: string) => {
    dispatchSpecGear({ type: "spec-changed", side: "off", spec: value });
    setError("");
  }, []);

  const handleMainGearItemsChange = useCallback(
    (gearItems: CharacterGearItem[] | undefined) => {
      dispatchSpecGear({ type: "gear-items-changed", side: "main", gearItems });
    },
    [],
  );

  const handleOffGearItemsChange = useCallback(
    (gearItems: CharacterGearItem[] | undefined) => {
      dispatchSpecGear({ type: "gear-items-changed", side: "off", gearItems });
    },
    [],
  );

  const handleSubmit = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!character.class) {
        return;
      }
      setError("");
      const result = parseCharacterSpecGearFields(
        {
          mainSpec: mainSpecGear.spec,
          mainGearScoreText: mainSpecGear.gearScoreText,
          offSpec: offSpecGear.spec,
          offGearScoreText: offSpecGear.gearScoreText,
        },
        character.class,
        locale,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onSave(character.id, {
        ...characterSpecGearUpdateFromDraft(result, specGearDraft),
        alsoOwnedItemIds,
      });
      onClose();
    },
    [
      alsoOwnedItemIds,
      character.class,
      character.id,
      locale,
      mainSpecGear,
      offSpecGear,
      onClose,
      onSave,
      specGearDraft,
    ],
  );

  const mainSpecLabel = t("characterEdit.mainSpecGear");
  const offSpecLabel = t("characterEdit.offSpecGear");

  return (
    <form onSubmit={handleSubmit} noValidate>
      <DialogTitle
        component="div"
        sx={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 1,
          columnGap: 1.5,
          rowGap: 0.75,
          pb: 1.25,
        }}
      >
        <Typography component="span" variant="h6">
          {t("characterEdit.title")}
        </Typography>
        <Divider
          flexItem
          orientation="vertical"
          sx={{ alignSelf: "stretch", my: 0.25 }}
        />
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 1,
            columnGap: 1.25,
            minHeight: 32,
          }}
        >
          <Typography
            component="span"
            variant="subtitle1"
            sx={{
              ...characterNameDisplaySx(character.class),
              lineHeight: 1.2,
            }}
          >
            {formatCharacterDisplayName(character.name)}
          </Typography>
          {character.class ? (
            <ClassOptionLabel
              characterClass={character.class}
              variant="body2"
              iconSize={16}
            />
          ) : null}
        </Box>
        {character.class ? (
          <Button
            type="button"
            size="small"
            variant="outlined"
            startIcon={<SwapHorizIcon />}
            disabled={!mainSpecGear.spec || !offSpecGear.spec}
            onClick={swapSpecs}
          >
            {t("characterEdit.swapSpecs")}
          </Button>
        ) : null}
        <CharacterTableOrderControl
          character={character}
          characters={characters}
          onMove={(direction) => onMoveCharacter(character.id, direction)}
          t={t}
        />
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.25}>
          {character.class ? (
            <Stack
              direction={{ xs: "column", md: "row" }}
              spacing={{ xs: 1.5, md: 2 }}
              divider={
                <Divider
                  flexItem
                  orientation="vertical"
                  sx={{ display: { xs: "none", md: "block" } }}
                />
              }
              sx={{ alignItems: "stretch" }}
            >
              <CharacterSpecGearColumn
                key={specsSwapped ? "original-off" : "original-main"}
                roleLabel={t("characterForm.main")}
                importSectionLabel={mainSpecLabel}
                spec={mainSpecGear.spec}
                gearScoreText={mainSpecGear.gearScoreText}
                initialGearScoreText={mainSpecGear.syncBaseline.gearScoreText}
                specName="mainSpec"
                gearScoreName="mainGearScore"
                specLabelId="character-main-spec-label"
                characterClass={character.class}
                gearItems={mainSpecGear.gearItems}
                initialGearItems={mainSpecGear.syncBaseline.gearItems}
                onSpecChange={handleMainSpecChange}
                onGearScoreTextChange={(value) => {
                  dispatchSpecGear({
                    type: "gear-score-changed",
                    side: "main",
                    value,
                  });
                  setError("");
                }}
                onGearItemsChange={handleMainGearItemsChange}
                onError={setError}
                onClearError={() => setError("")}
                locale={locale}
                t={t}
              />
              <CharacterSpecGearColumn
                key={specsSwapped ? "original-main" : "original-off"}
                roleLabel={t("characterForm.off")}
                importSectionLabel={offSpecLabel}
                spec={offSpecGear.spec}
                gearScoreText={offSpecGear.gearScoreText}
                initialGearScoreText={offSpecGear.syncBaseline.gearScoreText}
                specName="offSpec"
                gearScoreName="offGearScore"
                specLabelId="character-off-spec-label"
                characterClass={character.class}
                gearItems={offSpecGear.gearItems}
                initialGearItems={offSpecGear.syncBaseline.gearItems}
                onSpecChange={handleOffSpecChange}
                onGearScoreTextChange={(value) => {
                  dispatchSpecGear({
                    type: "gear-score-changed",
                    side: "off",
                    value,
                  });
                  setError("");
                }}
                onGearItemsChange={handleOffGearItemsChange}
                onError={setError}
                onClearError={() => setError("")}
                locale={locale}
                t={t}
              />
            </Stack>
          ) : null}
          <Divider />
          <CharacterAlsoOwnedGearSection
            itemIds={alsoOwnedItemIds}
            onItemIdsChange={setAlsoOwnedItemIds}
            onError={setError}
            onClearError={() => setError("")}
            locale={locale}
            t={t}
          />
          {error ? <FormErrorMessage message={error} /> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button type="submit" variant="contained">
          {t("common.save")}
        </Button>
      </DialogActions>
    </form>
  );
}

export function CharacterEditDialog({
  character,
  characters,
  onClose,
  onSave,
  onMoveCharacter,
}: CharacterEditDialogProps) {
  return (
    <Dialog open={character !== null} onClose={onClose} maxWidth="lg" fullWidth>
      {character ? (
        <CharacterEditDialogContent
          key={character.id}
          character={character}
          characters={characters}
          onClose={onClose}
          onSave={onSave}
          onMoveCharacter={onMoveCharacter}
        />
      ) : null}
    </Dialog>
  );
}
