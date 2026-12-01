import { Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import type { NotionError } from "@/schemas/notion";

const ERROR_MESSAGE: Record<NotionError["kind"], TranslationKey> = {
  conflict: "notionPane.errors.conflict",
  forbidden: "notionPane.errors.forbidden",
  http: "notionPane.errors.http",
  "invalid-request": "notionPane.errors.invalidRequest",
  "invalid-response": "notionPane.errors.invalidResponse",
  network: "notionPane.errors.network",
  "not-found": "notionPane.errors.notFound",
  overloaded: "notionPane.errors.overloaded",
  "rate-limited": "notionPane.errors.rateLimited",
  "stale-connection": "notionPane.errors.staleConnection",
  "stale-form": "notionPane.errors.staleForm",
  storage: "notionPane.errors.storage",
  "tab-changed": "notionPane.errors.tabChanged",
  "token-missing": "notionPane.tokenMissing",
  unauthorized: "notionPane.errors.unauthorized",
  "unavailable-destination": "notionPane.errors.unavailableDestination",
  "unknown-outcome": "notionPane.errors.unknownOutcome",
  validation: "notionPane.errors.validation",
};

export function NotionErrorNotice({
  error,
}: {
  error: NotionError;
}): React.JSX.Element {
  return (
    <Stack role="alert" spacing="small">
      <p className="notion-error-message">{t(ERROR_MESSAGE[error.kind])}</p>
      {error.step === "existing-pages" ? (
        <Hint>{t("notionPane.errors.existingCheckFailed")}</Hint>
      ) : null}
      {error.code ? <Hint>{error.code}</Hint> : null}
      {error.retryAt ? (
        <Hint>
          {t("notionPane.errors.retryAt", {
            date: new Date(error.retryAt).toLocaleString("ja-JP"),
          })}
        </Hint>
      ) : null}
    </Stack>
  );
}
