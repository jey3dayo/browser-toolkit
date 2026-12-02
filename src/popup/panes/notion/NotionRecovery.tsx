import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { t } from "@/i18n";
import type { NotionError } from "@/schemas/notion";
import { isNotionAuthError } from "@/utils/notion_auth_error";
import { canRetryNotionError } from "@/utils/notion_rate_limit";
import { NotionErrorNotice } from "./NotionErrorNotice";

type RecoveryProps = {
  error: NotionError;
  manageForms: () => void;
  openTokenSettings: () => void;
  retry?: () => void;
  retryLabel?: string;
};

export function NotionRecovery({
  error,
  manageForms,
  openTokenSettings,
  retry,
  retryLabel,
}: RecoveryProps): React.JSX.Element {
  const settings = isNotionAuthError(error);
  const manages =
    error.kind === "stale-form" ||
    error.kind === "forbidden" ||
    error.kind === "not-found" ||
    error.kind === "unavailable-destination";
  return (
    <Stack spacing="small">
      <NotionErrorNotice error={error} />
      <ButtonRow>
        {settings ? (
          <Button onClick={openTokenSettings} type="button" variant="primary">
            {t("notionPane.openSettings")}
          </Button>
        ) : null}
        {manages ? (
          <Button
            onClick={manageForms}
            type="button"
            variant={settings ? "ghost" : "primary"}
          >
            {t("notionPane.manage")}
          </Button>
        ) : null}
        {retry && canRetryNotionError(error) ? (
          <Button
            onClick={retry}
            type="button"
            variant={settings || manages ? "ghost" : "primary"}
          >
            {retryLabel ?? t("notionPane.retry")}
          </Button>
        ) : null}
      </ButtonRow>
    </Stack>
  );
}

export function NotionClipTargetLost({
  onBack,
  onReselect,
}: {
  onBack: () => void;
  onReselect: () => void;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      <p className="notion-error-message" role="alert">
        {t("notionPane.targetLost")}
      </p>
      <ButtonRow>
        <Button onClick={onReselect} type="button" variant="primary">
          {t("notionPane.reselectTab")}
        </Button>
        <Button onClick={onBack} type="button" variant="ghost">
          {t("notionPane.back")}
        </Button>
      </ButtonRow>
    </Stack>
  );
}

export type DestinationState =
  | "loading"
  | "unavailable"
  | "token-missing"
  | "failed"
  | "resolved";

export function NotionDestinationRecovery({
  failure,
  state,
  ...actions
}: Omit<RecoveryProps, "error"> & {
  failure?: NotionError;
  state: DestinationState;
}) {
  switch (state) {
    case "loading":
      return <ProgressStatus label={t("notionPane.loading")} standalone />;
    case "unavailable":
      return (
        <NotionRecovery
          error={{ kind: "unavailable-destination" }}
          {...actions}
        />
      );
    case "token-missing":
      return (
        <NotionRecovery
          error={{ kind: "token-missing" }}
          {...actions}
          retry={undefined}
        />
      );
    case "failed":
      return failure ? <NotionRecovery error={failure} {...actions} /> : null;
    default:
      return null;
  }
}
