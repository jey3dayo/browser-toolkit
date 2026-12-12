import { ProgressStatus } from "@/components/shared/ProgressStatus";

export function SummaryRunStatus({
  message,
  progressStartedAt,
}: {
  message: string;
  progressStartedAt: number | undefined;
}): React.JSX.Element {
  return (
    <div className="mbu-overlay-status summary-run-status" role="status">
      {progressStartedAt === undefined ? (
        message
      ) : (
        <ProgressStatus
          key={progressStartedAt}
          label={message}
          startedAt={progressStartedAt}
        />
      )}
    </div>
  );
}
