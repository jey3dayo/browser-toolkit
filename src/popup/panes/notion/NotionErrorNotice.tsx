import { useMemo } from "react";
import { Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import type { NotionError } from "@/schemas/notion";
import {
  isNotionAccessBlocked,
  isNotionWorkspaceLimit,
  recoversByWaiting,
} from "@/utils/notion_rate_limit";

const ERROR_MESSAGE: Record<NotionError["kind"], TranslationKey> = {
  conflict: "notionPane.errors.conflict",
  forbidden: "notionPane.errors.forbidden",
  http: "notionPane.errors.http",
  "invalid-request": "notionPane.errors.invalidRequest",
  "invalid-response": "notionPane.errors.invalidResponse",
  network: "notionPane.errors.network",
  "not-found": "notionPane.errors.notFound",
  overloaded: "notionPane.errors.overloaded",
  "page-not-found": "notionPane.errors.pageNotFound",
  "rate-limited": "notionPane.errors.rateLimited",
  "stale-connection": "notionPane.errors.staleConnection",
  "stale-form": "notionPane.errors.staleForm",
  storage: "notionPane.errors.storage",
  superseded: "notionPane.errors.superseded",
  "tab-changed": "notionPane.errors.tabChanged",
  "token-missing": "notionPane.tokenMissing",
  unauthorized: "notionPane.errors.unauthorized",
  "unavailable-destination": "notionPane.errors.unavailableDestination",
  "unknown-outcome": "notionPane.errors.unknownOutcome",
  "update-forbidden": "notionPane.errors.updateForbidden",
  validation: "notionPane.errors.validation",
};

const RELATIVE_WAIT_LIMIT_SECONDS = 60;

function errorMessage({ kind, rateLimitReason }: NotionError): TranslationKey {
  if (isNotionAccessBlocked(rateLimitReason)) {
    return "notionPane.errors.accessBlocked";
  }
  if (kind === "rate-limited" && isNotionWorkspaceLimit(rateLimitReason)) {
    return "notionPane.errors.rateLimitedWorkspace";
  }
  return ERROR_MESSAGE[kind];
}

function describeWait(retryAt: string | undefined): string {
  const retryTime = retryAt ? new Date(retryAt) : undefined;
  const seconds = retryTime
    ? Math.ceil((retryTime.getTime() - Date.now()) / 1000)
    : 0;
  if (!retryTime || seconds <= 0) {
    return t("notionPane.errors.retryLater");
  }
  return seconds <= RELATIVE_WAIT_LIMIT_SECONDS
    ? t("notionPane.errors.retryInSeconds", { seconds })
    : t("notionPane.errors.retryAtTime", {
        time: retryTime.toLocaleTimeString("ja-JP", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      });
}

function NotionRefusalNotice({
  error,
}: {
  error: NotionError;
}): React.JSX.Element {
  const waits = recoversByWaiting(error);
  const { retryAt } = error;
  const wait = useMemo(
    () => (waits ? describeWait(retryAt) : undefined),
    [retryAt, waits]
  );
  const codes = [error.code, error.rateLimitReason].filter(Boolean);
  const reason = errorMessage(error);
  return (
    <div className="notion-refusal">
      <p className="notion-refusal-lead">{t("notionPane.refusal.lead")}</p>
      <p className="notion-refusal-reason">
        {t(
          reason === "notionPane.errors.rateLimitedWorkspace"
            ? "notionPane.refusal.rateLimitedWorkspace"
            : reason
        )}
      </p>
      {wait ? <Hint>{wait}</Hint> : null}
      {codes.length > 0 ? <Hint>{codes.join(" · ")}</Hint> : null}
    </div>
  );
}

export function NotionRefusal({
  error,
}: {
  error: NotionError | undefined;
}): React.JSX.Element | null {
  return error ? <NotionRefusalNotice error={error} /> : null;
}

export function NotionErrorNotice({
  error,
  refusal,
}: {
  error: NotionError;
  refusal?: NotionError;
}): React.JSX.Element {
  const waits = recoversByWaiting(error);
  const { retryAt } = error;
  const wait = useMemo(
    () => (waits ? describeWait(retryAt) : undefined),
    [retryAt, waits]
  );
  const codes = [error.code, error.rateLimitReason].filter(Boolean);
  return (
    <Stack role={waits ? "status" : "alert"} spacing="small">
      <p className="notion-error-message">{t(errorMessage(error))}</p>
      {wait ? <Hint>{wait}</Hint> : null}
      {error.step === "existing-pages" ? (
        <Hint>{t("notionPane.errors.existingCheckFailed")}</Hint>
      ) : null}
      {codes.length > 0 ? <Hint>{codes.join(" · ")}</Hint> : null}
      <NotionRefusal error={refusal} />
    </Stack>
  );
}
