import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Tooltip } from "@/components/shared/Tooltip";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";

export function NotionClipHeadingActions({
  disabled,
  editDisabled,
  onEdit,
  onSwitch,
  toOptionsList,
}: {
  disabled: boolean;
  editDisabled: boolean;
  onEdit: () => void;
  onSwitch: () => void;
  toOptionsList: boolean;
}): React.JSX.Element {
  const editLabel = t("notionPane.editThisForm");
  return (
    <div className="notion-clip-heading-actions">
      <Button
        aria-label={
          toOptionsList ? undefined : t("notionPane.switchDestination")
        }
        disabled={disabled}
        onClick={onSwitch}
        size="small"
        type="button"
        variant="ghost"
      >
        {t(
          toOptionsList
            ? "notionPane.back"
            : "notionPane.switchDestinationShort"
        )}
      </Button>
      <Tooltip content={editLabel}>
        <Button
          aria-label={editLabel}
          className="notion-clip-edit"
          disabled={disabled || editDisabled}
          onClick={onEdit}
          size="small"
          type="button"
          variant="ghost"
        >
          <Icon aria-hidden="true" name="settings" size={16} />
        </Button>
      </Tooltip>
    </div>
  );
}

export function NotionClipHeading({
  assignment,
  children,
  destinationName,
  details,
  headingId,
  headingRef,
}: {
  assignment?: string;
  children?: React.ReactNode;
  destinationName: string;
  details: string;
  headingId: string;
  headingRef: React.Ref<HTMLHeadingElement>;
}): React.JSX.Element {
  return (
    <div className="notion-clip-destination">
      <Hint>{t("notionPane.destinationCaption")}</Hint>
      <div className="notion-clip-heading">
        <PaneTitle id={headingId} ref={headingRef} tabIndex={-1}>
          {destinationName}
        </PaneTitle>
        {children}
      </div>
      {details ? <Hint>{details}</Hint> : null}
      {assignment ? <Hint>{assignment}</Hint> : null}
    </div>
  );
}
