import { useCallback, useMemo } from "react";
import { Icon } from "@/components/icon";
import { Field } from "@/components/shared/Field";
import { Stack } from "@/components/shared/Layout";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "@/components/shared/Menu";
import { Select } from "@/components/shared/Select";
import { t } from "@/i18n";
import { useMenuFocus } from "@/popup/panes/notion/NotionFieldMenu";
import { NotionFieldRow } from "@/popup/panes/notion/NotionFieldRow";
import { BlockContentPanel } from "@/popup/panes/notion/NotionFormBlockContent";
import {
  type FormBlockRow,
  formBlockIcon,
  formBlockValue,
} from "@/popup/panes/notion/notionFormBlocks";
import { focusRowEditor } from "@/popup/panes/notion/notionRowFocus";
import {
  NOTION_FORM_BLOCK_TYPES,
  type NotionFormBlock,
} from "@/schemas/notion";

export type BlockChange = (id: string, block: NotionFormBlock) => void;

export type FocusTarget =
  | { kind: "add" }
  | { id: string; kind: "menu" }
  | { id: string; kind: "editor" };

export function focusTargetElement(
  root: HTMLElement,
  target: FocusTarget
): void {
  if (target.kind === "add") {
    root.querySelector<HTMLElement>("[data-block-add]")?.focus();
    return;
  }
  if (target.kind === "editor") {
    focusRowEditor(root, target.id);
    return;
  }
  [...root.querySelectorAll<HTMLElement>("[data-block-menu]")]
    .find((candidate) => candidate.dataset.blockMenu === target.id)
    ?.focus();
}

function blockTypeLabel(type: NotionFormBlock["type"]): string {
  return t(`notionPane.block.type.${type}`);
}

const POSITIONS = ["before", "after"] as const;

function BlockPanel({
  block,
  disabled,
  error,
  id,
  label,
  onChange,
}: {
  block: NotionFormBlock;
  disabled: boolean;
  error?: string;
  id: string;
  label: string;
  onChange: (block: NotionFormBlock) => void;
}): React.JSX.Element {
  const positionOptions = useMemo(
    () =>
      POSITIONS.map((value) => ({
        label: t(
          value === "before"
            ? "settings.notion.blockPositionBefore"
            : "settings.notion.blockPositionAfter"
        ),
        value,
      })),
    []
  );
  const changePosition = useCallback(
    (value: string | null) => {
      const position = POSITIONS.find((candidate) => candidate === value);
      if (position) {
        onChange({ ...block, position });
      }
    },
    [block, onChange]
  );
  return (
    <Stack spacing="small">
      <BlockContentPanel
        block={block}
        disabled={disabled}
        error={error}
        id={id}
        label={label}
        onChange={onChange}
      />
      <Field
        htmlFor={`${id}-position`}
        label={t("settings.notion.blockPosition")}
      >
        <Select
          disabled={disabled}
          onValueChange={changePosition}
          options={positionOptions}
          triggerId={`${id}-position`}
          value={block.position}
          variant="pattern"
        />
      </Field>
    </Stack>
  );
}

function BlockMenu({
  disabled,
  id,
  label,
  onEdit,
  onRemove,
}: {
  disabled: boolean;
  id: string;
  label: string;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
}): React.JSX.Element {
  const { finalFocus, keepFocus, onOpenChange } = useMenuFocus();
  const settingsLabel = t("settings.notion.rowSettings", { name: label });
  const edit = useCallback(() => {
    keepFocus();
    onEdit(id);
  }, [id, keepFocus, onEdit]);
  const remove = useCallback(() => {
    keepFocus();
    onRemove(id);
  }, [id, keepFocus, onRemove]);
  return (
    <Menu onOpenChange={onOpenChange}>
      <MenuTrigger
        aria-label={settingsLabel}
        className="notion-row-button"
        data-block-menu={id}
        disabled={disabled}
        size="small"
        title={settingsLabel}
        variant="ghost"
      >
        <Icon aria-hidden="true" name="ellipsis" size={16} />
      </MenuTrigger>
      <MenuPopup finalFocus={finalFocus}>
        <MenuItem icon="pencil" onClick={edit}>
          {t("settings.notion.menu.edit")}
        </MenuItem>
        <MenuItem icon="close" onClick={remove}>
          {t("settings.notion.menu.removeBlock")}
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

export function BlockRow({
  disabled,
  editingPaused,
  error,
  expanded,
  index,
  onChange,
  onEdit,
  onRemove,
  onToggle,
  panelId,
  row,
}: {
  disabled: boolean;
  editingPaused: boolean;
  error?: string;
  expanded: boolean;
  index: number;
  onChange: BlockChange;
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  onToggle: (id: string) => void;
  panelId: string;
  row: FormBlockRow;
}): React.JSX.Element {
  const { block, id } = row;
  const type = blockTypeLabel(block.type);
  const label = t("settings.notion.blockRow", { index, type });
  const toggle = useCallback(() => onToggle(id), [id, onToggle]);
  const editRow = useCallback(() => onEdit(id), [id, onEdit]);
  const change = useCallback(
    (next: NotionFormBlock) => onChange(id, next),
    [id, onChange]
  );
  return (
    <NotionFieldRow
      expanded={expanded}
      icon={formBlockIcon(block.type)}
      label={label}
      menu={
        <BlockMenu
          disabled={disabled}
          id={id}
          label={label}
          onEdit={onEdit}
          onRemove={onRemove}
        />
      }
      name={type}
      onEdit={editRow}
      onToggle={toggle}
      panelId={panelId}
      panelKey={id}
      required={false}
      toggleDisabled={editingPaused}
      value={formBlockValue(block)}
      valueDisabled={editingPaused}
    >
      <BlockPanel
        block={block}
        disabled={disabled}
        error={error}
        id={`${panelId}-value`}
        label={label}
        onChange={change}
      />
    </NotionFieldRow>
  );
}

function BlockTypeChoice({
  onChoose,
  type,
}: {
  onChoose: (type: NotionFormBlock["type"]) => void;
  type: NotionFormBlock["type"];
}): React.JSX.Element {
  const choose = useCallback(() => onChoose(type), [onChoose, type]);
  return (
    <MenuItem icon={formBlockIcon(type)} onClick={choose}>
      {blockTypeLabel(type)}
    </MenuItem>
  );
}

export function AddBlockMenu({
  disabled,
  onAdd,
}: {
  disabled: boolean;
  onAdd: (type: NotionFormBlock["type"]) => void;
}): React.JSX.Element {
  const { finalFocus, keepFocus, onOpenChange } = useMenuFocus();
  const add = useCallback(
    (type: NotionFormBlock["type"]) => {
      keepFocus();
      onAdd(type);
    },
    [keepFocus, onAdd]
  );
  return (
    <Menu onOpenChange={onOpenChange}>
      <MenuTrigger
        className="notion-row-add"
        data-block-add=""
        disabled={disabled}
        size="small"
        variant="ghost"
      >
        <Icon aria-hidden="true" name="plus" size={14} />
        {t("settings.notion.addBlock")}
      </MenuTrigger>
      <MenuPopup align="start" finalFocus={finalFocus}>
        {NOTION_FORM_BLOCK_TYPES.map((type) => (
          <BlockTypeChoice key={type} onChoose={add} type={type} />
        ))}
      </MenuPopup>
    </Menu>
  );
}
