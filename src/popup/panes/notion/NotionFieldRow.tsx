import { useCallback, useState } from "react";
import { Icon, type IconName } from "@/components/icon";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { t } from "@/i18n";
import type { NotionRowValue } from "@/popup/panes/notion/notionFieldSummary";

const VISIBLE_FIXED_VALUES = 3;

function TruncatedText({
  className,
  text,
}: {
  className: string;
  text: string;
}): React.JSX.Element {
  const [truncated, setTruncated] = useState(false);
  const measure = useCallback((event: React.PointerEvent<HTMLSpanElement>) => {
    const { clientWidth, scrollWidth } = event.currentTarget;
    setTruncated(scrollWidth > clientWidth);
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
    case "fixed": {
      const rest = value.values.slice(VISIBLE_FIXED_VALUES);
      return (
        <>
          {value.values.slice(0, VISIBLE_FIXED_VALUES).map((text) => (
            <Badge className="notion-row-chip" key={text} variant="chipNeutral">
              <TruncatedText className="notion-row-chip-text" text={text} />
            </Badge>
          ))}
          {rest.length > 0 ? (
            <>
              <span className="notion-row-more" title={rest.join("、")}>
                {t("settings.notion.summary.more", { count: rest.length })}
              </span>
              <span className="mbu-visually-hidden">{rest.join("、")}</span>
            </>
          ) : null}
        </>
      );
    }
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
          <Button
            aria-controls={expanded ? panelId : undefined}
            aria-expanded={expanded}
            aria-label={editLabel}
            className="notion-row-button"
            disabled={toggleDisabled}
            onClick={onToggle}
            size="small"
            title={editLabel}
            type="button"
            variant="ghost"
          >
            <Icon
              aria-hidden="true"
              name={expanded ? "chevron-down" : "chevron-right"}
              size={16}
            />
          </Button>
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
