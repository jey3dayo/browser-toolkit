import { useMemo } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import type { NotionStale } from "@/schemas/notion";
import { canRetryNotionError } from "@/utils/notion_rate_limit";

function describeFetchTime(fetchedAt: string): string {
  const fetched = new Date(fetchedAt);
  const today = fetched.toDateString() === new Date().toDateString();
  return fetched.toLocaleString("ja-JP", {
    ...(!today && { day: "numeric", month: "numeric" }),
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function NotionStaleNotice({
  onRefresh,
  stale: { error, fetchedAt },
}: {
  onRefresh?: () => void;
  stale: NotionStale;
}): React.JSX.Element {
  const time = useMemo(() => describeFetchTime(fetchedAt), [fetchedAt]);
  return (
    <Stack spacing="small">
      {error ? <NotionErrorNotice error={error} /> : null}
      <Hint role="status">{t("notionPane.staleSince", { time })}</Hint>
      {onRefresh && !(error && !canRetryNotionError(error)) ? (
        <ButtonRow>
          <Button onClick={onRefresh} type="button" variant="outline">
            {t("settings.notion.refresh")}
          </Button>
        </ButtonRow>
      ) : null}
    </Stack>
  );
}
