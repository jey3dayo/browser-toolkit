import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/icon";
import { SortableList } from "@/components/SortableList";
import { Field } from "@/components/shared/Field";
import { Fieldset } from "@/components/shared/Fieldset";
import { Stack } from "@/components/shared/Layout";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuTrigger,
} from "@/components/shared/Menu";
import { Select } from "@/components/shared/Select";
import { Textarea } from "@/components/shared/Textarea";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { useMenuFocus } from "@/popup/panes/notion/NotionFieldMenu";
import { NotionFieldRow } from "@/popup/panes/notion/NotionFieldRow";
import { NotionTextField } from "@/popup/panes/notion/NotionPropertyInputs";
import {
  type ContentRow,
  contentRows,
  FORM_BLOCK_IMAGE_SOURCES,
  FORM_BLOCK_LINK_SOURCES,
  type FormBlockRow,
  type FormBlockSource,
  formBlockIcon,
  formBlockValue,
  newFormBlock,
  pageContentValue,
  reorderFormBlockRows,
} from "@/popup/panes/notion/notionFormBlocks";
import {
  focusRowEditor,
  useRowPanelReveal,
} from "@/popup/panes/notion/notionRowFocus";
import {
  NOTION_FORM_BLOCK_LIMIT,
  NOTION_FORM_BLOCK_TYPES,
  NOTION_TEXT_LIMIT,
  type NotionFormBlock,
} from "@/schemas/notion";

type FocusTarget =
  | { kind: "add" }
  | { id: string; kind: "menu" }
  | { id: string; kind: "editor" };

type BlockChange = (id: string, block: NotionFormBlock) => void;

function focusTargetElement(root: HTMLElement, target: FocusTarget): void {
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

function SourcePanel<Source extends FormBlockSource>({
  disabled,
  error,
  id,
  label,
  onSourceChange,
  onUrlChange,
  source,
  sources,
  url,
}: {
  disabled: boolean;
  error?: string;
  id: string;
  label: string;
  onSourceChange: (source: Source) => void;
  onUrlChange: (url: string) => void;
  source: Source;
  sources: readonly Source[];
  url?: string;
}): React.JSX.Element {
  const options = useMemo(
    () =>
      sources.map((value) => ({
        label: t(`notionPane.source.${value}`),
        value,
      })),
    [sources]
  );
  const choose = useCallback(
    (value: string | null) => {
      const next = sources.find((candidate) => candidate === value);
      if (next) {
        onSourceChange(next);
      }
    },
    [onSourceChange, sources]
  );
  return (
    <Stack spacing="small">
      <Select
        ariaLabel={t("settings.notion.fieldSource", { name: label })}
        disabled={disabled}
        onValueChange={choose}
        options={options}
        value={source}
        variant="pattern"
      />
      {url === undefined ? null : (
        <NotionTextField
          disabled={disabled}
          error={error}
          id={id}
          label={t("settings.notion.blockUrl")}
          onChange={onUrlChange}
          type="url"
          value={url}
        />
      )}
    </Stack>
  );
}

function BlockContentPanel({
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
}): React.JSX.Element | null {
  const { position } = block;
  const changeText = useCallback(
    (event: ChangeEvent<HTMLTextAreaElement>) =>
      onChange({
        position,
        text: event.currentTarget.value,
        type: "paragraph",
      }),
    [onChange, position]
  );
  const changeImageSource = useCallback(
    (source: (typeof FORM_BLOCK_IMAGE_SOURCES)[number]) =>
      onChange(
        source === "fixed"
          ? { position, source, type: "image", url: "" }
          : { position, source, type: "image" }
      ),
    [onChange, position]
  );
  const changeImageUrl = useCallback(
    (url: string) =>
      onChange({ position, source: "fixed", type: "image", url }),
    [onChange, position]
  );
  const changeLinkSource = useCallback(
    (source: (typeof FORM_BLOCK_LINK_SOURCES)[number]) =>
      onChange(
        source === "fixed"
          ? { position, source, type: "bookmark", url: "" }
          : { position, source, type: "bookmark" }
      ),
    [onChange, position]
  );
  const changeLinkUrl = useCallback(
    (url: string) =>
      onChange({ position, source: "fixed", type: "bookmark", url }),
    [onChange, position]
  );
  switch (block.type) {
    case "paragraph":
      return (
        <Field htmlFor={id} label={t("settings.notion.blockText")}>
          <Textarea
            aria-describedby={error ? `${id}-error` : undefined}
            aria-invalid={error ? true : undefined}
            disabled={disabled}
            id={id}
            maxLength={NOTION_TEXT_LIMIT}
            onChange={changeText}
            rows={3}
            value={block.text}
            variant="pattern"
          />
          {error ? (
            <Hint className="hint--danger" id={`${id}-error`} role="alert">
              {error}
            </Hint>
          ) : null}
        </Field>
      );
    case "image":
      return (
        <SourcePanel
          disabled={disabled}
          error={error}
          id={id}
          label={label}
          onSourceChange={changeImageSource}
          onUrlChange={changeImageUrl}
          source={block.source}
          sources={FORM_BLOCK_IMAGE_SOURCES}
          url={block.source === "fixed" ? block.url : undefined}
        />
      );
    case "bookmark":
      return (
        <SourcePanel
          disabled={disabled}
          error={error}
          id={id}
          label={label}
          onSourceChange={changeLinkSource}
          onUrlChange={changeLinkUrl}
          source={block.source}
          sources={FORM_BLOCK_LINK_SOURCES}
          url={block.source === "fixed" ? block.url : undefined}
        />
      );
    default:
      return null;
  }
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

function BlockRow({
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

function AddBlockMenu({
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

export function NotionFormContentBlocks({
  disabled,
  editingPaused,
  errors,
  onChange,
  pageContent,
  rows,
  submitAttempt,
}: {
  disabled: boolean;
  editingPaused: boolean;
  errors?: ReadonlyMap<string, string>;
  onChange: (rows: FormBlockRow[]) => void;
  pageContent: boolean;
  rows: FormBlockRow[];
  submitAttempt: number;
}): React.JSX.Element {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [seenAttempt, setSeenAttempt] = useState(submitAttempt);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const items = useMemo(() => contentRows(rows), [rows]);
  const displayedIds = useMemo(
    () => items.flatMap(({ block, id: rowId }) => (block ? [rowId] : [])),
    [items]
  );
  const hintId = `${id}-hint`;
  const full = rows.length >= NOTION_FORM_BLOCK_LIMIT;

  if (submitAttempt !== seenAttempt) {
    setSeenAttempt(submitAttempt);
    const failed = [...(errors?.keys() ?? [])];
    if (failed.some((key) => !open.has(key))) {
      setOpen(new Set([...open, ...failed]));
    }
  }

  useEffect(() => {
    if (focusTarget && rootRef.current) {
      focusTargetElement(rootRef.current, focusTarget);
      setFocusTarget(null);
    }
  }, [focusTarget]);
  const showPanel = useRowPanelReveal(rootRef);

  const toggle = useCallback(
    (key: string) => {
      setOpen((current) => {
        const next = new Set(current);
        if (!next.delete(key)) {
          next.add(key);
        }
        return next;
      });
      showPanel(key);
    },
    [showPanel]
  );
  const edit = useCallback(
    (key: string) => {
      setOpen((current) => new Set([...current, key]));
      setFocusTarget({ id: key, kind: "editor" });
      showPanel(key);
    },
    [showPanel]
  );
  const add = useCallback(
    (type: NotionFormBlock["type"]) => {
      const row = { block: newFormBlock(type), id: crypto.randomUUID() };
      onChange([...rows, row]);
      edit(row.id);
    },
    [edit, onChange, rows]
  );
  const remove = useCallback(
    (key: string) => {
      const index = displayedIds.indexOf(key);
      const neighbor = displayedIds[index + 1] ?? displayedIds[index - 1];
      onChange(rows.filter((row) => row.id !== key));
      setFocusTarget(
        neighbor ? { id: neighbor, kind: "menu" } : { kind: "add" }
      );
    },
    [displayedIds, onChange, rows]
  );
  const change = useCallback<BlockChange>(
    (key, block) =>
      onChange(rows.map((row) => (row.id === key ? { block, id: key } : row))),
    [onChange, rows]
  );
  const reorder = useCallback(
    (ordered: ContentRow[]) => onChange(reorderFormBlockRows(ordered)),
    [onChange]
  );
  const renderRow = useCallback(
    (row: ContentRow) =>
      row.block ? (
        <BlockRow
          disabled={disabled}
          editingPaused={editingPaused}
          error={errors?.get(row.id)}
          expanded={open.has(row.id)}
          index={displayedIds.indexOf(row.id) + 1}
          onChange={change}
          onEdit={edit}
          onRemove={remove}
          onToggle={toggle}
          panelId={`${id}-${row.id}`}
          row={row}
        />
      ) : (
        <NotionFieldRow
          icon="file-text"
          name={t("settings.notion.pageContentRow")}
          required={false}
          value={pageContentValue(pageContent)}
        />
      ),
    [
      change,
      disabled,
      edit,
      editingPaused,
      errors,
      id,
      open,
      pageContent,
      remove,
      displayedIds,
      toggle,
    ]
  );

  return (
    <Fieldset aria-describedby={hintId} legend={t("settings.notion.blocks")}>
      <Hint id={hintId}>{t("settings.notion.blocksHint")}</Hint>
      <div className="notion-row-list" ref={rootRef}>
        <SortableList disabled={disabled} items={items} onReorder={reorder}>
          {renderRow}
        </SortableList>
        <AddBlockMenu disabled={disabled || full} onAdd={add} />
      </div>
      {full ? (
        <Hint role="status">
          {t("settings.notion.blockLimit", { count: NOTION_FORM_BLOCK_LIMIT })}
        </Hint>
      ) : null}
    </Fieldset>
  );
}
