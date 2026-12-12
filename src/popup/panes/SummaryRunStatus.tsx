import { ProgressStatus } from "@/components/shared/ProgressStatus";

export function SummaryRunStatus({
  busy,
  message,
  progressStartedAt,
}: {
  busy: boolean;
  message: string;
  progressStartedAt: number | undefined;
}): React.JSX.Element {
  return (
    <div
      className="mbu-overlay-status summary-run-status"
      data-busy={busy || undefined}
      role="status"
    >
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
