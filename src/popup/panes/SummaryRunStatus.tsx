import { ProgressStatus } from "@/components/shared/ProgressStatus";

export function SummaryRunStatus({
  message,
  sending,
}: {
  message: string;
  sending: boolean;
}): React.JSX.Element {
  return (
    <div className="mbu-overlay-status summary-run-status" role="status">
      {sending ? <ProgressStatus label={message} /> : message}
    </div>
  );
}
