import { useCallback, useEffect, useRef } from "react";
import { is } from "valibot";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PaneSurface } from "@/popup/panes";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import type { EditingClip } from "@/popup/panes/notion/useNotionClip";
import { NotionDatabaseUrlSchema } from "@/schemas/notion";

export function NotionUnknownOutcome({
  active,
  blocked,
  destinationRecovery,
  destinationName,
  resolvedUrl,
  isActive,
  onConfirmSaved,
  onRetry,
  openUrl,
  surface,
}: {
  active: EditingClip;
  blocked: boolean;
  destinationName: string;
  resolvedUrl?: string;
  destinationRecovery: React.ReactNode;
  isActive: boolean;
  onConfirmSaved: () => void;
  onRetry: () => void;
  openUrl: (url: string) => void;
  surface: PaneSurface;
}): React.JSX.Element {
  const { busy, draft, error, rejection } = active;
  const url = resolvedUrl ?? draft.schema.databaseUrl;
  const databaseUrl = is(NotionDatabaseUrlSchema, url) ? url : undefined;
  const context = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (isActive) {
      context.current?.focus();
    }
  }, [isActive]);

  const openDestination = useCallback(() => {
    if (databaseUrl) {
      openUrl(databaseUrl);
    }
  }, [databaseUrl, openUrl]);

  return (
    <Stack spacing="small">
      {error ? (
        <NotionErrorNotice
          error={error}
          refusal={busy ? undefined : rejection}
        />
      ) : null}
      <p className="notion-outcome-context" ref={context} tabIndex={-1}>
        {t("notionPane.unknownOutcome.destination", {
          name: destinationName,
        })}
      </p>
      <p className="notion-outcome-context">
        {t("notionPane.unknownOutcome.title", { title: draft.input.title })}
      </p>
      {databaseUrl ? null : (
        <Hint>{t("notionPane.unknownOutcome.findByName")}</Hint>
      )}
      <Hint>
        {t(
          surface === "popup"
            ? "notionPane.unknownOutcome.popupInstructions"
            : "notionPane.unknownOutcome.optionsInstructions"
        )}
      </Hint>
      {databaseUrl ? (
        <ButtonRow>
          <Button
            disabled={Boolean(busy)}
            onClick={openDestination}
            type="button"
            variant="primary"
          >
            {t("notionPane.unknownOutcome.openDestination")}
          </Button>
        </ButtonRow>
      ) : null}
      {destinationRecovery}
      {surface === "options" ? (
        <>
          <ButtonRow>
            <Button
              disabled={Boolean(busy)}
              onClick={onConfirmSaved}
              type="button"
              variant="ghost"
            >
              {t("notionPane.unknownOutcome.confirmSaved")}
            </Button>
            <Button
              disabled={blocked || Boolean(busy)}
              onClick={onRetry}
              type="button"
              variant="ghost"
            >
              {t("notionPane.unknownOutcome.retry")}
            </Button>
          </ButtonRow>
          {blocked ? (
            <Hint>{t("notionPane.unknownOutcome.retryBlocked")}</Hint>
          ) : null}
          {busy ? (
            <ProgressStatus
              label={t("notionPane.saving")}
              standalone
              startedAt={busy.startedAt}
            />
          ) : null}
        </>
      ) : null}
    </Stack>
  );
}
