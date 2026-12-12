import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { t } from "@/i18n";
import type { NotionError } from "@/schemas/notion";
import { isNotionAuthError } from "@/utils/notion_auth_error";
import { canRetryNotionError } from "@/utils/notion_rate_limit";
import { NotionErrorNotice } from "./NotionErrorNotice";
import { awaitsRememberedTarget, type ClipView } from "./notionClipState";

type RecoveryProps = {
  error: NotionError;
  id?: string;
  manageForms: () => void;
  openTokenSettings: () => void;
  retry?: () => void;
  retryLabel?: string;
};

export function NotionRecovery({
  error,
  id,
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
    <Stack id={id} spacing="small" tabIndex={id ? -1 : undefined}>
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

function NotionClipRememberedTarget({
  lost,
  onBack,
  onReselect,
}: {
  lost: boolean;
  onBack: () => void;
  onReselect: () => void;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      {lost ? (
        <p className="notion-error-message" role="alert">
          {t("notionPane.targetLost")}
        </p>
      ) : (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      )}
      <ButtonRow>
        <Button
          onClick={onReselect}
          type="button"
          variant={lost ? "primary" : "outline"}
        >
          {t("notionPane.reselectTab")}
        </Button>
        <Button onClick={onBack} type="button" variant="ghost">
          {t("notionPane.back")}
        </Button>
      </ButtonRow>
    </Stack>
  );
}

export function NotionClipLoadStatus({
  onBack,
  onReselect,
  view,
}: {
  onBack: () => void;
  onReselect: () => void;
  view: ClipView;
}): React.JSX.Element | null {
  if (awaitsRememberedTarget(view)) {
    return (
      <NotionClipRememberedTarget
        lost={view.screen === "target-lost"}
        onBack={onBack}
        onReselect={onReselect}
      />
    );
  }
  return view.screen === "loading" ? (
    <ProgressStatus label={t("notionPane.loading")} standalone />
  ) : null;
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
