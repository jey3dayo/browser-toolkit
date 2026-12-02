import { Button } from "@/components/shared/Button";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";

export function NotionClipHeading({
  assignment,
  destinationName,
  details,
  disabled,
  headingId,
  headingRef,
  onBack,
  onSwitch,
}: {
  assignment?: string;
  destinationName: string;
  details: string;
  disabled: boolean;
  headingId: string;
  headingRef: React.Ref<HTMLHeadingElement>;
  onBack?: () => void;
  onSwitch: () => void;
}): React.JSX.Element {
  const toOptionsList = Boolean(onBack);
  return (
    <div className="notion-clip-destination">
      <Hint>{t("notionPane.destinationCaption")}</Hint>
      <div className="notion-clip-heading">
        <PaneTitle id={headingId} ref={headingRef} tabIndex={-1}>
          {destinationName}
        </PaneTitle>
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
      </div>
      {details ? <Hint>{details}</Hint> : null}
      {assignment ? <Hint>{assignment}</Hint> : null}
    </div>
  );
}
