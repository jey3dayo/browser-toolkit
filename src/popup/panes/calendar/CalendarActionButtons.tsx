import { type MouseEvent, useCallback } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow } from "@/components/shared/Layout";
import { t } from "@/i18n";

type CalendarActionButtonState = {
  visible: boolean;
  enabled: boolean;
};

type Props = {
  onRun: (trigger: HTMLElement) => void;
  busy?: boolean;
  onCopy: () => void;
  onOpenCalendar: () => void;
  onDownloadIcs: () => void;
  copyState: { enabled: boolean };
  googleState: CalendarActionButtonState;
  icsState: CalendarActionButtonState;
};

export function CalendarActionButtons(props: Props): React.JSX.Element {
  const { busy, onRun } = props;
  const handleRun = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      onRun(event.currentTarget);
    },
    [onRun]
  );
  return (
    <ButtonRow>
      <Button
        data-testid="calendar-run"
        disabled={busy}
        focusableWhenDisabled
        onClick={handleRun}
        type="button"
        variant="primary"
      >
        {t("calendarPane.run")}
      </Button>
      <Button
        data-testid="calendar-copy"
        disabled={!props.copyState.enabled}
        onClick={props.onCopy}
        type="button"
        variant="ghost"
      >
        {t("common.copy")}
      </Button>
      {props.googleState.visible ? (
        <Button
          data-testid="calendar-open-google"
          disabled={!props.googleState.enabled}
          onClick={props.onOpenCalendar}
          type="button"
          variant="ghost"
        >
          {t("calendarPane.googleCalendar")}
        </Button>
      ) : null}
      {props.icsState.visible ? (
        <Button
          data-testid="calendar-download-ics"
          disabled={!props.icsState.enabled}
          onClick={props.onDownloadIcs}
          type="button"
          variant="ghost"
        >
          .ics
        </Button>
      ) : null}
    </ButtonRow>
  );
}
