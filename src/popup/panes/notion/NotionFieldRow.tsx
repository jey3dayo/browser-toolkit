import { Icon, type IconName } from "@/components/icon";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import { t } from "@/i18n";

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
  summary,
  toggleDisabled = false,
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
  summary: string;
  toggleDisabled?: boolean;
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
        <div className="notion-row-text">
          <strong className="notion-row-name">{name}</strong>
          <span className="notion-row-value">{summary}</span>
        </div>
        {required || hidden ? (
          <span className="notion-row-badges">
            {required ? (
              <Badge variant="badgeInfo">
                {t("settings.notion.rowRequired")}
              </Badge>
            ) : null}
            {hidden ? (
              <Badge variant="badgeInfo">
                {t("settings.notion.rowHidden")}
              </Badge>
            ) : null}
          </span>
        ) : null}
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
