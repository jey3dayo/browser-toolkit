import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/shared/Badge";
import { Button } from "@/components/shared/Button";
import {
  EditorPanel,
  PaneCard,
  RowBetween,
  Stack,
} from "@/components/shared/Layout";
import { TextOutput } from "@/components/shared/TextOutput";
import {
  EmptyMessage,
  Hint,
  HintText,
  PaneTitle,
} from "@/components/shared/Typography";
import { i18n } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { ActionHistoryEntry } from "@/storage/types";
import { copyToClipboard } from "@/utils/clipboard";

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleString("ja-JP", {
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    month: "2-digit",
  });
}

type HistoryEntryRowProps = {
  entry: ActionHistoryEntry;
  onCopy: (text: string) => void;
  copyLabel: string;
};

function HistoryEntryRow({
  entry,
  onCopy,
  copyLabel,
}: HistoryEntryRowProps): React.JSX.Element {
  const handleCopyClick = useCallback(() => {
    onCopy(entry.text);
  }, [entry.text, onCopy]);

  return (
    <EditorPanel>
      <RowBetween>
        <div>
          <Badge variant="chipSoft">{entry.actionTitle}</Badge>
          <HintText style={{ marginLeft: "8px" }}>
            {formatDate(entry.createdAt)}
          </HintText>
        </div>
        <Button
          onClick={handleCopyClick}
          size="small"
          type="button"
          variant="ghost"
        >
          {copyLabel}
        </Button>
      </RowBetween>
      <TextOutput
        size="small"
        style={{ marginTop: "8px", whiteSpace: "pre-wrap" }}
        variant="summary"
      >
        {entry.text.length > 200 ? `${entry.text.slice(0, 200)}…` : entry.text}
      </TextOutput>
    </EditorPanel>
  );
}

export function HistoryPane(props: PopupPaneBaseProps): React.JSX.Element {
  const { t } = useTranslation(undefined, { i18n });
  const [history, setHistory] = useState<ActionHistoryEntry[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await props.runtime.storageLocalGet(["actionHistory"]);
      if (cancelled) {
        return;
      }
      if (Result.isSuccess(result)) {
        setHistory(result.value.actionHistory ?? []);
      }
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [props.runtime]);

  const clearHistory = useCallback(async (): Promise<void> => {
    try {
      const result = await props.runtime.storageLocalSet({ actionHistory: [] });
      if (Result.isFailure(result)) {
        props.notify.error(t("history.errors.clearFailed"));
        return;
      }
      setHistory([]);
      props.notify.success(t("history.success.cleared"));
    } catch {
      props.notify.error(t("history.errors.clearFailed"));
    }
  }, [props.notify, props.runtime, t]);

  const copyEntry = useCallback(
    async (text: string): Promise<void> => {
      const result = await copyToClipboard(text);
      if (Result.isSuccess(result)) {
        props.notify.success(t("history.success.copied"));
        return;
      }
      props.notify.error(t("history.errors.copyFailed"));
    },
    [props.notify, t]
  );

  const handleClearHistoryClick = useCallback(() => {
    clearHistory().catch(() => {});
  }, [clearHistory]);

  const handleCopyEntry = useCallback(
    (text: string) => {
      copyEntry(text).catch(() => {});
    },
    [copyEntry]
  );

  return (
    <PaneCard>
      <RowBetween>
        <PaneTitle>{t("history.title")}</PaneTitle>
        {history.length > 0 ? (
          <Button
            onClick={handleClearHistoryClick}
            type="button"
            variant="danger"
          >
            {t("history.clearAll")}
          </Button>
        ) : null}
      </RowBetween>
      <Hint>{t("history.description")}</Hint>

      {history.length === 0 ? (
        <EmptyMessage>{t("history.empty")}</EmptyMessage>
      ) : (
        <Stack>
          {history.map((entry) => (
            <HistoryEntryRow
              copyLabel={t("common.copy")}
              entry={entry}
              key={entry.id}
              onCopy={handleCopyEntry}
            />
          ))}
        </Stack>
      )}
    </PaneCard>
  );
}
