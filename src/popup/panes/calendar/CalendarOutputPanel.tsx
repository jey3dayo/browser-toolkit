import { OutputPanel, RowBetween } from "@/components/shared/Layout";
import { Textarea } from "@/components/shared/Textarea";
import { EmptyMessage, MetaTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";

type Props = {
  outputTitle: string;
  outputValue: string;
  running: boolean;
};

export function CalendarOutputPanel(props: Props): React.JSX.Element {
  return (
    <OutputPanel aria-busy={props.running} className="settings-output-panel">
      <RowBetween>
        <MetaTitle>{props.outputTitle}</MetaTitle>
      </RowBetween>
      {props.running ? (
        <EmptyMessage className="summary-output summary-output--sm summary-output-waiting">
          {t("popup.summaryTarget.waitingForResult")}
        </EmptyMessage>
      ) : (
        <Textarea
          data-testid="calendar-output"
          readOnly
          size="small"
          value={props.outputValue}
          variant="summary"
        />
      )}
    </OutputPanel>
  );
}
