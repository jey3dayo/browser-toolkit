import {
  useCallback,
  useEffect,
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
          {t("settings.notion.summary.fixedUnset")}
        </Badge>
      );
    default:
      return <span className="notion-row-empty">{value.label}</span>;
  }
}

export function NotionFieldRow({
  children,
  expanded = false,
  hidden = false,
  icon,
  menu,
  name,
  label = name,
  onToggle,
  panelId,
  panelKey,
  required,
  toggleDisabled = false,
  value,
}: {
  children?: React.ReactNode;
  expanded?: boolean;
  hidden?: boolean;
  icon: IconName;
  label?: string;
  menu?: React.ReactNode;
  name: string;
  onToggle?: () => void;
  panelId?: string;
  panelKey?: string;
  required: boolean;
  toggleDisabled?: boolean;
  value?: NotionRowValue;
}): React.JSX.Element {
  const editLabel = t("settings.notion.rowEdit", { name: label });
  const spacer = (
    <span aria-hidden="true" className="notion-row-button notion-row-spacer" />
  );
  return (
    <div className="notion-row">
      <div className="notion-row-summary">
        <span aria-hidden="true" className="notion-row-icon">
          <Icon name={icon} size={16} />
        </span>
        <TruncatedText className="notion-row-name" text={name} />
        <div className="notion-row-value">
          {value ? (
            <>
              <Icon
                aria-hidden="true"
                className="notion-row-arrow"
                name="arrow-right"
                size={14}
              />
              <span className="notion-row-chips">
                <RowValue value={value} />
              </span>
            </>
          ) : null}
          {required || hidden ? (
            <span className="notion-row-badges">
              {required ? (
                <Badge variant="badgeNeutral">
                  {t("settings.notion.rowRequired")}
                </Badge>
              ) : null}
              {hidden ? (
                <Badge variant="badgeNeutral">
                  {t("settings.notion.rowHidden")}
                </Badge>
              ) : null}
            </span>
          ) : null}
        </div>
        {onToggle ? (
          <Tooltip
            content={
              <span className="notion-row-tooltip">
                {t("settings.notion.rowEdit", { name })}
              </span>
            }
          >
            <Button
              aria-controls={expanded ? panelId : undefined}
              aria-expanded={expanded}
              aria-label={editLabel}
              className="notion-row-button"
              disabled={toggleDisabled}
              onClick={onToggle}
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
        ) : (
          spacer
        )}
        {menu ?? spacer}
      </div>
      {expanded && onToggle ? (
        <div
          className="notion-row-panel"
          data-field-panel={panelKey}
          id={panelId}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
