import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon, type IconName } from "@/components/icon";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { Tooltip } from "@/components/shared/Tooltip";
import { t } from "@/i18n";
import type { NotionRowValue } from "@/popup/panes/notion/notionFieldSummary";

const VISIBLE_FIXED_VALUES = 3;
const OVERFLOW_TOLERANCE = 0.5;
const CLAMP_TOLERANCE = 1;

function useFittingCount(most: number, fewest: number) {
  const list = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState(0);
  const [fitted, setFitted] = useState({ count: most, width });
  const count = fitted.width === width ? fitted.count : most;

  useEffect(() => {
    const element = list.current;
    if (!element || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const inlineSize = entries.at(-1)?.contentRect.width;
      if (inlineSize !== undefined) {
        setWidth(Math.round(inlineSize));
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = list.current;
    const last = element?.lastElementChild;
    if (!(element && last) || count <= fewest) {
      return;
    }
    const overflow =
      last.getBoundingClientRect().right -
      element.getBoundingClientRect().right;
    if (overflow > OVERFLOW_TOLERANCE) {
      setFitted({ count: count - 1, width });
    }
  }, [count, fewest, width]);

  return { count, list };
}

function fixedChipClass(shown: number, total: number): string {
  if (shown > 1) {
    return "notion-row-chip notion-row-chip--whole";
  }
  return total > 1
    ? "notion-row-chip notion-row-chip--lead"
    : "notion-row-chip";
}

function FixedValues({ values }: { values: string[] }): React.JSX.Element {
  const { count, list } = useFittingCount(
    Math.min(values.length, VISIBLE_FIXED_VALUES),
    values.length > 1 ? 0 : 1
  );
  const rest = values.slice(count);
  const chipClass = fixedChipClass(count, values.length);
  return (
    <span className="notion-row-fixed" ref={list}>
      {values.slice(0, count).map((text) => (
        <Badge className={chipClass} key={text} variant="chipNeutral">
          <TruncatedText className="notion-row-chip-text" text={text} />
        </Badge>
      ))}
      {rest.length > 0 ? (
        <span className="notion-row-more" title={rest.join("、")}>
          {count > 0
            ? t("settings.notion.summary.more", { count: rest.length })
            : t("settings.notion.summary.fixedCount", { count: rest.length })}
          <span className="mbu-visually-hidden">{rest.join("、")}</span>
        </span>
      ) : null}
    </span>
  );
}

export function TruncatedText({
  className,
  text,
}: {
  className: string;
  text: string;
}): React.JSX.Element {
  const [truncated, setTruncated] = useState<boolean>(false);
  const measure = useCallback((event: React.PointerEvent<HTMLSpanElement>) => {
    const { clientHeight, clientWidth, scrollHeight, scrollWidth } =
      event.currentTarget;
    setTruncated(
      scrollWidth > clientWidth || scrollHeight - clientHeight > CLAMP_TOLERANCE
    );
  }, []);
  return (
    <span
      className={className}
      onPointerEnter={measure}
      title={truncated ? text : undefined}
    >
      {text}
    </span>
  );
}

function RowValue({ value }: { value: NotionRowValue }): React.JSX.Element {
  switch (value.kind) {
    case "page":
      return (
        <>
          <Badge className="notion-row-chip" variant="chipSoft">
            <Icon aria-hidden="true" name={value.icon} size={14} />
            <TruncatedText
              className="notion-row-chip-text"
              text={value.label}
            />
          </Badge>
          {value.fallback ? (
            <TruncatedText
              className="notion-row-fallback"
              text={t("settings.notion.summary.fallback", {
                value: value.fallback,
              })}
            />
          ) : null}
        </>
      );
    case "fixed":
      return (
        <FixedValues key={value.values.join("\n")} values={value.values} />
      );
    case "unset":
      return (
        <Badge
          className="notion-row-chip notion-row-chip--unset"
          variant="chipNeutral"
        >
          {value.label ?? t("settings.notion.summary.fixedUnset")}
        </Badge>
      );
    case "choose":
      return (
        <Badge className="notion-row-chip" variant="chipNeutral">
          <Icon aria-hidden="true" name="chevron-down" size={14} />
          <TruncatedText className="notion-row-chip-text" text={value.label} />
        </Badge>
      );
    default:
      return <span className="notion-row-empty">{value.label}</span>;
  }
}

function RowValueDisplay({
  disabled,
  label,
  onEdit,
  value,
}: {
  disabled: boolean;
  label: string;
  onEdit?: () => void;
  value: NotionRowValue;
}): React.JSX.Element {
  const valueId = useId();
  const chips = (
    <span className="notion-row-chips" id={onEdit ? valueId : undefined}>
      <RowValue value={value} />
    </span>
  );
  if (!onEdit) {
    return chips;
  }
  return (
    <Button
      aria-describedby={valueId}
      aria-label={label}
      className="notion-row-value-button"
      disabled={disabled}
      onClick={onEdit}
      type="button"
    >
      {chips}
    </Button>
  );
}

function RowToggle({
  disabled,
  expanded,
  controls,
  label,
  onToggle,
  panelKey,
  tooltip,
}: {
  controls: string | undefined;
  disabled: boolean;
  expanded: boolean;
  label: string;
  onToggle: () => void;
  panelKey: string | undefined;
  tooltip: string;
}): React.JSX.Element {
  const toggle = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      event.currentTarget.focus();
      onToggle();
    },
    [onToggle]
  );
  return (
    <Tooltip content={<span className="notion-row-tooltip">{tooltip}</span>}>
      <Button
        aria-controls={expanded ? controls : undefined}
        aria-expanded={expanded}
        aria-label={label}
        className="notion-row-button"
        data-field-toggle={panelKey}
        disabled={disabled}
        onClick={toggle}
        size="small"
        type="button"
        variant="ghost"
      >
        <Icon
          aria-hidden="true"
          name={expanded ? "chevron-down" : "chevron-right"}
          size={16}
        />
      </Button>
    </Tooltip>
  );
}

function RowBadges({
  hidden,
  required,
}: {
  hidden: boolean;
  required: boolean;
}): React.JSX.Element | null {
  if (!(required || hidden)) {
    return null;
  }
  return (
    <span className="notion-row-badges">
      {required ? (
        <Badge variant="badgeNeutral">{t("settings.notion.rowRequired")}</Badge>
      ) : null}
      {hidden ? (
        <Badge variant="badgeNeutral">{t("settings.notion.rowHidden")}</Badge>
      ) : null}
    </span>
  );
}

function RowValueCell({
  editing,
  editorId,
  hidden,
  label,
  onEdit,
  panelKey,
  required,
  value,
  valueDisabled,
  valueEditor,
}: {
  editing: boolean;
  editorId: string;
  hidden: boolean;
  label: string;
  onEdit?: () => void;
  panelKey: string | undefined;
  required: boolean;
  value?: NotionRowValue;
  valueDisabled: boolean;
  valueEditor?: React.ReactNode;
}): React.JSX.Element {
  const inline = editing && valueEditor;
  return (
    <div className="notion-row-value">
      {value ? (
        <Icon
          aria-hidden="true"
          className="notion-row-arrow"
          name="arrow-right"
          size={14}
        />
      ) : null}
      {value && inline ? (
        <span
          className="notion-row-editor"
          data-field-editor={panelKey}
          id={editorId}
        >
          {valueEditor}
        </span>
      ) : null}
      {value && !inline ? (
        <RowValueDisplay
          disabled={valueDisabled}
          label={label}
          onEdit={onEdit}
          value={value}
        />
      ) : null}
      <RowBadges hidden={hidden} required={required} />
    </div>
  );
}

export function NotionFieldRow({
  children,
  expanded = false,
  hidden = false,
  icon,
  menu,
  name,
  nameEditor,
  label = name,
  onEdit,
  onToggle,
  panelId,
  panelKey,
  required,
  toggleDisabled = false,
  value,
  valueDisabled = false,
  valueEditor,
}: {
  children?: React.ReactNode;
  expanded?: boolean;
  hidden?: boolean;
  icon: IconName;
  label?: string;
  menu?: React.ReactNode;
  name: string;
  nameEditor?: React.ReactNode;
  onEdit?: () => void;
  onToggle?: () => void;
  panelId?: string;
  panelKey?: string;
  required: boolean;
  toggleDisabled?: boolean;
  value?: NotionRowValue;
  valueDisabled?: boolean;
  valueEditor?: React.ReactNode;
}): React.JSX.Element {
  const editorId = useId();
  const editing = expanded && Boolean(onToggle);
  const spacer = (
    <span aria-hidden="true" className="notion-row-button notion-row-spacer" />
  );
  const controls = [
    editing && (nameEditor || valueEditor) ? editorId : undefined,
    panelId,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="notion-row">
      <div className="notion-row-summary">
        <span aria-hidden="true" className="notion-row-icon">
          <Icon name={icon} size={16} />
        </span>
        {editing && nameEditor ? (
          <span
            className="notion-row-name-editor"
            data-field-editor={panelKey}
            id={editorId}
          >
            {nameEditor}
          </span>
        ) : (
          <TruncatedText className="notion-row-name" text={name} />
        )}
        <RowValueCell
          editing={editing}
          editorId={editorId}
          hidden={hidden}
          label={t("settings.notion.rowEdit", { name: label })}
          onEdit={onToggle ? onEdit : undefined}
          panelKey={panelKey}
          required={required}
          value={value}
          valueDisabled={valueDisabled}
          valueEditor={valueEditor}
        />
        {onToggle ? (
          <RowToggle
            controls={controls || undefined}
            disabled={toggleDisabled}
            expanded={expanded}
            label={t("settings.notion.rowToggle", { name: label })}
            onToggle={onToggle}
            panelKey={panelKey}
            tooltip={t("settings.notion.rowToggle", { name })}
          />
        ) : (
          spacer
        )}
        {menu ?? spacer}
      </div>
      {editing ? (
        <div
          className={
            nameEditor || valueEditor
              ? "notion-row-panel notion-row-panel--aligned"
              : "notion-row-panel"
          }
          data-field-panel={panelKey}
          id={panelId}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
