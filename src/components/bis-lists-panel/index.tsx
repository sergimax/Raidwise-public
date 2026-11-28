import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import {
  Box,
  Button,
  Chip,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from "@mui/material";
import { useCallback, useEffect, useMemo } from "react";
import { specsForClass } from "../../data/class-specs.ts";
import { useTranslation } from "../../i18n/use-translation.ts";
import {
  getLocalizedClassName,
  getLocalizedSpecName,
} from "../../i18n/localized-domain.ts";
import { useBisListsContext } from "../../hooks/use-bis-lists-context.ts";
import type { BisListsSessionState } from "../../hooks/use-bis-lists-session-state.ts";
import { useBisListsEditorState } from "../../hooks/use-bis-lists-editor-state.ts";
import { StorageProblem } from "../storage-problem/index.tsx";
import { WowDataGate } from "../wow-data-gate/index.tsx";
import { useClipboard } from "../../hooks/use-clipboard.ts";
import { ClipboardFallback } from "../clipboard-fallback/index.tsx";
import { Classes, type ClassName as ClassNameType } from "../../types/characters.ts";
import {
  hasBuiltInBisForSpec,
  isLocalBisPreset,
} from "../../utils/bis-preset-policy.ts";
import { isSlotEditing, type BisSlotDraft } from "../../utils/bis-list-editor.ts";
import { formatBisListCopyText } from "../../utils/format-bis-list-copy.ts";
import type { CharacterEquipContext } from "../../utils/item-equip-restrictions.ts";
import { hideExternalWowTooltips } from "../../utils/hide-external-wow-tooltips.ts";
import { BisSlotRow } from "../bis-slot-row/index.tsx";
import { ClassOptionLabel } from "../class-option-label/index.tsx";
import { FilterSection } from "../filter-unit/filter-section.tsx";
import { FormErrorMessage } from "../form-error-message/index.tsx";
import { SpecOptionLabel } from "../spec-option-label/index.tsx";
import { BisListSaveForm } from "./bis-list-save-form.tsx";
import {
  BIS_ITEMS_CONTENT_MAX_HEIGHT_XS_PX,
  FILTER_UNIT_GRID_GAP_SPACING,
  getBisItemsContentMaxHeight,
  getBisListsContentMaxHeight,
  getBisListsGridTemplateColumns,
} from "./constants.ts";

const bisClassSpecSelectSx = {
  "& .MuiSelect-select": {
    display: "flex",
    alignItems: "center",
    overflow: "hidden",
    pr: "2rem !important",
  },
} as const;

const bisOverflowVisibleContentSx = { overflow: "visible" } as const;

/** Scroll lives on an inner box (with hide-on-scroll); section content stays visible. */
const bisItemsContentSx = {
  overflow: "visible",
} as const;

const bisItemsScrollSx = {
  maxHeight: {
    xs: BIS_ITEMS_CONTENT_MAX_HEIGHT_XS_PX,
    md: getBisItemsContentMaxHeight(),
  },
  overflowY: "auto",
  pr: 0.5,
  minWidth: 0,
} as const;

const bisListsContentSx = {
  maxHeight: getBisListsContentMaxHeight(),
  overflowY: "auto",
  pr: 0.25,
} as const;

export type BisListsPanelProps = {
  session: BisListsSessionState;
};

export function BisListsPanel(props: BisListsPanelProps) {
  const bisLists = useBisListsContext();
  return (
    <Stack spacing={1.25}>
      <StorageProblem {...bisLists} filename="raidwise-bis-lists" />
      <WowDataGate><BisListsEditor {...props} /></WowDataGate>
    </Stack>
  );
}

function BisListsEditor({ session }: BisListsPanelProps) {
  const { t, locale } = useTranslation();
  const bisLists = useBisListsContext();
  const { className, spec, setClassName, setSpec } = session;

  const classSpecs = useMemo(() => specsForClass(className), [className]);
  const activeSpec = classSpecs.includes(spec) ? spec : (classSpecs[0] ?? "");
  const presets = useMemo(
    () => bisLists.getPresetsForSpec(className, activeSpec),
    [activeSpec, bisLists, className],
  );
  const selectedPreset = useMemo(
    () => bisLists.getSelectedPreset(className, activeSpec),
    [activeSpec, bisLists, className],
  );
  const hasBuiltIn = hasBuiltInBisForSpec(className, activeSpec);
  const isCustomListCreation = !hasBuiltIn && presets.length === 0;
  const selectedPresetId = selectedPreset?.id;
  const isBuiltInPresetSelected = Boolean(
    selectedPreset && !isLocalBisPreset(selectedPreset),
  );
  const editorSessionKey = `${className}:${activeSpec}:${selectedPresetId ?? "none"}`;
  const optionalMark = t("common.optional");

  const equipContext = useMemo<CharacterEquipContext>(
    () => ({ className, spec: activeSpec }),
    [activeSpec, className],
  );

  const editor = useBisListsEditorState({
    editorSessionKey,
    className,
    activeSpec,
    selectedPreset,
    isBuiltInPresetSelected,
    equipContext,
    bisLists,
  });
  const {
    slotDrafts,
    slotErrors,
    editingSlots,
    saveListName,
    setSaveListName,
    error,
    clearError,
    hasSlotErrors,
    hasUnconfirmedSlots,
    handleConfirmSlot,
    handleStartEditSlot,
    handleCancelEditSlot,
    handleClearSlot,
    handleClearAllSlots,
    handleSaveList,
    handleItemsTextChange,
    handleItemsTextBlur,
  } = editor;

  const canClearAllSlots =
    !isBuiltInPresetSelected &&
    slotDrafts.some(
      (slotDraft) =>
        slotDraft.itemIds.length > 0 || slotDraft.itemsText.trim() !== "",
    );

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      bisLists.selectPreset(className, activeSpec, presetId);
      clearError();
    },
    [activeSpec, bisLists, className, clearError],
  );

  const handleDeleteLocalPreset = useCallback(
    (presetId: string) => {
      bisLists.deleteLocalPreset(className, activeSpec, presetId);
      clearError();
    },
    [activeSpec, bisLists, className, clearError],
  );

  const copyListText = useMemo(
    () =>
      formatBisListCopyText({
        slots: slotDrafts.map((slotDraft) => ({
          slot: slotDraft.slot,
          itemIds: slotDraft.itemIds,
        })),
        locale,
      }),
    [locale, slotDrafts],
  );

  const { copied: listCopied, copyFailed, copy } = useClipboard(copyListText);

  useEffect(() => () => hideExternalWowTooltips(), []);

  const slotDraftBySlot = useMemo(() => {
    const bySlot = new Map<number, { draft: BisSlotDraft; index: number }>();
    for (const [index, draft] of slotDrafts.entries()) {
      bySlot.set(draft.slot, { draft, index });
    }
    return bySlot;
  }, [slotDrafts]);

  const renderGearSlotRow = useCallback(
    (slot: number) => {
      const entry = slotDraftBySlot.get(slot);
      if (!entry) {
        return null;
      }
      return (
        <BisSlotRow
          key={slot}
          slotIndex={entry.index}
          slotDraft={entry.draft}
          validationError={slotErrors[entry.draft.slot]}
          isEditing={isSlotEditing(
            entry.draft,
            editingSlots,
            isBuiltInPresetSelected,
          )}
          readOnly={isBuiltInPresetSelected}
          equipContext={equipContext}
          onItemsTextChange={handleItemsTextChange}
          onItemsTextBlur={handleItemsTextBlur}
          onConfirm={handleConfirmSlot}
          onStartEdit={handleStartEditSlot}
          onCancelEdit={handleCancelEditSlot}
          onClearSlot={handleClearSlot}
        />
      );
    },
    [
      editingSlots,
      equipContext,
      handleCancelEditSlot,
      handleClearSlot,
      handleConfirmSlot,
      handleItemsTextBlur,
      handleItemsTextChange,
      handleStartEditSlot,
      isBuiltInPresetSelected,
      slotDraftBySlot,
      slotErrors,
    ],
  );

  const listsDescription = isCustomListCreation
    ? t("bisPanel.listsHelperCustom", {
        class: getLocalizedClassName(className, locale),
        spec: getLocalizedSpecName(className, activeSpec, locale),
      })
    : t("bisPanel.listsHelper");

  const itemsDescription = isBuiltInPresetSelected
    ? t("bisPanel.itemsHelperBuiltin")
    : t("bisPanel.itemsHelperEdit");

  const itemsListName = isCustomListCreation
    ? t("bisPanel.newCustomList")
    : (selectedPreset?.name ?? t("bisPanel.presetDefault"));

  const itemsTitleActions = (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
      {!isBuiltInPresetSelected ? (
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          disabled={!canClearAllSlots}
          aria-label={t("bisPanel.clearAllSlotsAria")}
          onClick={handleClearAllSlots}
        >
          {t("bisPanel.clearAllSlots")}
        </Button>
      ) : null}
      <Button
        size="small"
        variant="outlined"
        startIcon={<ContentCopyIcon fontSize="small" />}
        disabled={!copyListText}
        aria-label={t("bisPanel.copyListAria")}
        onClick={() => {
          void copy();
        }}
      >
        {listCopied ? t("bisPanel.copied") : t("bisPanel.copyList")}
      </Button>
    </Stack>
  );

  const saveListForm = (
    <BisListSaveForm
      name={saveListName}
      nameError={error?.kind === "name" ? error.code : undefined}
      onNameChange={(name) => {
        setSaveListName(name);
        clearError();
      }}
      onSave={handleSaveList}
      disabled={hasSlotErrors || hasUnconfirmedSlots}
    />
  );

  const slotEditor = slotDrafts.length === 0 ? null : (
    <Box
      sx={bisItemsScrollSx}
      onScroll={hideExternalWowTooltips}
      onMouseLeave={hideExternalWowTooltips}
    >
      <Stack spacing={0}>
        {slotDrafts.map(({ slot }) => renderGearSlotRow(slot))}
      </Stack>
    </Box>
  );

  return (
    <Stack spacing={1.25}>
      {copyFailed && <ClipboardFallback text={copyListText} />}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: {
            xs: "minmax(0, 1fr)",
            md: getBisListsGridTemplateColumns(),
          },
          gap: FILTER_UNIT_GRID_GAP_SPACING,
          alignItems: "start",
          width: "100%",
          maxWidth: "100%",
        }}
      >
        <Stack spacing={1.5} useFlexGap sx={{ minWidth: 0 }}>
          <FilterSection
            step={1}
            title={t("bisPanel.classAndSpec")}
            description={t("bisPanel.classAndSpecHelper")}
            contentSx={bisOverflowVisibleContentSx}
          >
            <Stack spacing={1.25}>
              <FormControl size="small" fullWidth>
                <InputLabel id="bis-class-label">{t("common.class")}</InputLabel>
                <Select
                  labelId="bis-class-label"
                  label={t("common.class")}
                  value={className}
                  sx={bisClassSpecSelectSx}
                  renderValue={(selectedName) => {
                    const selectedClass = Classes.find(
                      (option) => option.name === selectedName,
                    );
                    if (!selectedClass) {
                      return selectedName;
                    }
                    return <ClassOptionLabel characterClass={selectedClass} />;
                  }}
                  onChange={(event) => {
                    setClassName(event.target.value as ClassNameType);
                    clearError();
                  }}
                >
                  {Classes.map((characterClass) => (
                    <MenuItem key={characterClass.name} value={characterClass.name}>
                      <ClassOptionLabel characterClass={characterClass} />
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl size="small" fullWidth>
                <InputLabel id="bis-spec-label">{t("common.spec")}</InputLabel>
                <Select
                  labelId="bis-spec-label"
                  label={t("common.spec")}
                  value={activeSpec}
                  sx={bisClassSpecSelectSx}
                  renderValue={(selectedSpec) => (
                    <SpecOptionLabel className={className} spec={selectedSpec} />
                  )}
                  onChange={(event) => {
                    setSpec(event.target.value);
                    clearError();
                  }}
                >
                  {classSpecs.map((specName) => (
                    <MenuItem key={specName} value={specName}>
                      <SpecOptionLabel className={className} spec={specName} />
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Stack>
          </FilterSection>

          <FilterSection
            step={2}
            title={t("bisPanel.lists")}
            description={listsDescription}
            contentSx={bisListsContentSx}
          >
            {isCustomListCreation ? (
              <Typography variant="caption" color="text.secondary">
                {t("bisPanel.localListsOnly")}
              </Typography>
            ) : (
              <Stack spacing={0.75}>
                {presets.map((preset) => {
                  const isSelected = preset.id === selectedPresetId;
                  const isLocal = isLocalBisPreset(preset);
                  const isBuiltIn = !isLocal;

                  return (
                    <Chip
                      key={preset.id}
                      icon={isBuiltIn ? <LockOutlinedIcon /> : undefined}
                      label={preset.name}
                      variant={isSelected ? "filled" : "outlined"}
                      color={isSelected ? (isBuiltIn ? "secondary" : "primary") : "default"}
                      onClick={() => handleSelectPreset(preset.id)}
                      onDelete={isLocal ? () => handleDeleteLocalPreset(preset.id) : undefined}
                      sx={{
                        width: "100%",
                        justifyContent: "flex-start",
                        pl: isBuiltIn ? 0.5 : undefined,
                        ...(isBuiltIn && {
                          borderStyle: isSelected ? "solid" : "dashed",
                          opacity: isSelected ? 1 : 0.88,
                        }),
                        "& .MuiChip-label": {
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        },
                      }}
                    />
                  );
                })}
                {!hasBuiltIn ? (
                  <Typography variant="caption" color="text.secondary">
                    {t("bisPanel.localListsOnly")}
                  </Typography>
                ) : null}
              </Stack>
            )}
          </FilterSection>
        </Stack>

        <FilterSection
          step={3}
          title={t("bisPanel.items")}
          subtitle={itemsListName}
          description={itemsDescription}
          titleActions={itemsTitleActions}
          contentSx={bisItemsContentSx}
        >
          {slotEditor}
        </FilterSection>

        <FilterSection
          step={4}
          title={t("bisPanel.saveTitle")}
          titleMark={optionalMark}
          description={t("bisPanel.saveHelper")}
          contentSx={bisOverflowVisibleContentSx}
        >
          {saveListForm}
        </FilterSection>
      </Box>

      {error?.kind === "slots" ? <FormErrorMessage message={error.message} /> : null}
    </Stack>
  );
}
