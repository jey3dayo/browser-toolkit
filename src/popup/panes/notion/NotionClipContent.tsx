import { useCallback, useMemo } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Select } from "@/components/shared/Select";
import { Hint } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import type {
  NotionClipContentView,
  NotionContentFailure,
} from "@/popup/panes/notion/notionClipPlan";
import type { ClipView } from "@/popup/panes/notion/notionClipState";
import { clipActionLabel } from "@/popup/panes/notion/notionFormContentSettings";
import { NOTION_CLIP_ACTIONS, type NotionClipAction } from "@/schemas/notion";

const FAILURE_MESSAGE: Record<NotionContentFailure, TranslationKey> = {
  empty: "notionPane.content.empty",
  "tab-changed": "notionPane.errors.tabChanged",
  unavailable: "notionPane.content.unavailable",
};

function NotionClipActionSelect({
  action,
  disabled,
  onChange,
}: {
  action: NotionClipAction;
  disabled: boolean;
  onChange: (action: NotionClipAction) => void;
}): React.JSX.Element {
  const options = useMemo(
    () =>
      NOTION_CLIP_ACTIONS.map((value) => ({
        label: clipActionLabel(value),
        value,
      })),
    []
  );
  const change = useCallback(
    (value: string | null) => {
      const next = NOTION_CLIP_ACTIONS.find((candidate) => candidate === value);
      if (next) {
        onChange(next);
      }
    },
    [onChange]
  );
  return (
    <Select
      ariaLabel={t("notionPane.clipAction.label")}
      className="notion-clip-action"
      disabled={disabled}
      onValueChange={change}
      options={options}
      value={action}
    />
  );
}

export function NotionClipActionControl({
  content,
  view,
}: {
  content: NotionClipContentView;
  view: ClipView;
}): React.JSX.Element | null {
  if (
    view.screen !== "editing" ||
    view.existing ||
    view.error?.kind === "unknown-outcome"
  ) {
    return null;
  }
  return (
    <NotionClipActionSelect
      action={content.action}
      disabled={Boolean(view.busy)}
      onChange={content.changeAction}
    />
  );
}

export function NotionClipContentNotice({
  content,
}: {
  content: NotionClipContentView;
}): React.JSX.Element {
  const { action, changeAction, plan, reselect, retry, state } = content;
  const switchToBookmark = useCallback(
    () => changeAction("bookmark"),
    [changeAction]
  );
  if (action === "bookmark") {
    return <Hint>{t("notionPane.bodyOmitted")}</Hint>;
  }
  return (
    <Stack spacing="small">
      {plan.needsBody ? null : <Hint>{t("notionPane.content.bodyOff")}</Hint>}
      {plan.needsBody &&
      (state.status === "idle" || state.status === "loading") ? (
        <ProgressStatus label={t("notionPane.content.loading")} standalone />
      ) : null}
      {state.status === "failed" && plan.needsBody ? (
        <Stack spacing="small">
          <p className="notion-error-message" role="alert">
            {t(FAILURE_MESSAGE[state.reason])}
          </p>
          <ButtonRow>
            {state.reason === "tab-changed" ? (
              <Button onClick={reselect} type="button" variant="primary">
                {t("notionPane.reselectTab")}
              </Button>
            ) : null}
            {state.reason === "unavailable" ? (
              <Button onClick={retry} type="button" variant="primary">
                {t("notionPane.retry")}
              </Button>
            ) : null}
            <Button
              onClick={switchToBookmark}
              type="button"
              variant={state.reason === "empty" ? "primary" : "ghost"}
            >
              {t("notionPane.content.switchToBookmark")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
      {plan.blocked ? null : (
        <Hint role="status">
          {plan.blocks.length > 0
            ? t("notionPane.content.ready", { count: plan.blocks.length })
            : t("notionPane.content.nothingToSave")}
        </Hint>
      )}
      {plan.truncated ? <Hint>{t("notionPane.content.truncated")}</Hint> : null}
      {plan.imageOmitted ? (
        <Hint>{t("notionPane.content.imageOmitted")}</Hint>
      ) : null}
      {plan.blocksOmitted > 0 ? (
        <Hint>
          {t("notionPane.content.blocksOmitted", {
            count: plan.blocksOmitted,
          })}
        </Hint>
      ) : null}
    </Stack>
  );
}
