import { useCallback, useId } from "react";
import { Badge } from "@/components/shared/Badge";
import { PaneCard, RowBetween, Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PaneNavigator } from "@/popup/panes";
import { CalendarActionButtons } from "@/popup/panes/calendar/CalendarActionButtons";
import { CalendarOutputPanel } from "@/popup/panes/calendar/CalendarOutputPanel";
import { CalendarTargetsField } from "@/popup/panes/calendar/CalendarTargetsField";
import { useCalendarRun } from "@/popup/panes/calendar/useCalendarRun";
import { useCalendarTargets } from "@/popup/panes/calendar/useCalendarTargets";
import { SummaryRunStatus } from "@/popup/panes/SummaryRunStatus";
import type { PopupPaneBaseProps } from "@/popup/panes/types";

export type CalendarPaneProps = PopupPaneBaseProps & {
  navigate: PaneNavigator;
};

export function CalendarPane(props: CalendarPaneProps): React.JSX.Element {
  const { navigate, notify, runtime } = props;

  const googleId = useId();
  const icsId = useId();

  const { targets, hasGoogle, hasIcs, toggleTarget } = useCalendarTargets({
    notify,
    runtime,
  });

  const {
    output,
    outputTitle,
    outputValue,
    canCopyOutput,
    canOpenCalendar,
    canDownloadIcs,
    confirmation,
    busy,
    progressStartedAt,
    statusMessage,
    runCalendar,
    copyOutput,
    openCalendar,
    downloadIcs,
  } = useCalendarRun({
    hasGoogle,
    hasIcs,
    navigate,
    notify,
    runtime,
    targets,
  });

  const handleCopy = useCallback(() => {
    copyOutput().catch(() => {});
  }, [copyOutput]);

  const handleDownloadIcs = useCallback(() => {
    downloadIcs();
  }, [downloadIcs]);

  const handleOpenCalendar = useCallback(() => {
    openCalendar();
  }, [openCalendar]);

  const handleRun = useCallback(
    (trigger: HTMLElement) => {
      runCalendar(trigger).catch(() => {});
    },
    [runCalendar]
  );

  return (
    <PaneCard className="settings-surface calendar-settings-pane">
      <section className="settings-pane-overview">
        <RowBetween className="settings-surface-heading">
          <Stack spacing="small">
            <Hint>{t("calendarPane.description")}</Hint>
          </Stack>
          {output.status === "ready" ? (
            <Badge data-testid="calendar-source" variant="chipSoft">
              {output.sourceLabel}
            </Badge>
          ) : null}
        </RowBetween>
      </section>

      <section className="settings-pane-card">
        <CalendarTargetsField
          googleId={googleId}
          hasGoogle={hasGoogle}
          hasIcs={hasIcs}
          icsId={icsId}
          onToggle={toggleTarget}
        />

        <div className="summary-run-controls">
          <CalendarActionButtons
            busy={busy}
            copyState={{ enabled: canCopyOutput }}
            googleState={{ enabled: canOpenCalendar, visible: hasGoogle }}
            icsState={{ enabled: canDownloadIcs, visible: hasIcs }}
            onCopy={handleCopy}
            onDownloadIcs={handleDownloadIcs}
            onOpenCalendar={handleOpenCalendar}
            onRun={handleRun}
          />
          <SummaryRunStatus
            busy={busy}
            message={statusMessage}
            progressStartedAt={progressStartedAt}
          />
        </div>
      </section>

      {confirmation}
      <CalendarOutputPanel
        outputTitle={outputTitle}
        outputValue={outputValue}
        running={output.status === "running"}
      />
    </PaneCard>
  );
}
