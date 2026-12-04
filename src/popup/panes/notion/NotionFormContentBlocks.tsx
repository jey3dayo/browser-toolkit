import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { SortableList } from "@/components/SortableList";
import { Fieldset } from "@/components/shared/Fieldset";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionFieldRow } from "@/popup/panes/notion/NotionFieldRow";
import {
  AddBlockMenu,
  type BlockChange,
  BlockRow,
  type FocusTarget,
  focusTargetElement,
} from "@/popup/panes/notion/NotionFormBlockRow";
import {
  type ContentRow,
  contentRows,
  type FormBlockRow,
  newFormBlock,
  pageContentValue,
  reorderFormBlockRows,
} from "@/popup/panes/notion/notionFormBlocks";
import { useRowPanelReveal } from "@/popup/panes/notion/notionRowFocus";
import {
  NOTION_FORM_BLOCK_LIMIT,
  type NotionFormBlock,
} from "@/schemas/notion";

export function NotionFormContentBlocks({
  disabled,
  editingPaused,
  errors,
  onChange,
  rows,
  submitAttempt,
}: {
  disabled: boolean;
  editingPaused: boolean;
  errors?: ReadonlyMap<string, string>;
  onChange: (rows: FormBlockRow[]) => void;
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
          value={pageContentValue()}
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
