import { useCallback, useId } from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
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
import {
  clipActionDescription,
  clipActionLabel,
} from "@/popup/panes/notion/notionFormContentSettings";
import {
  NOTION_CLIP_ACTIONS,
  type NotionClipAction,
  type NotionFormContent,
  notionFormContent,
} from "@/schemas/notion";

const FAILURE_MESSAGE: Record<NotionContentFailure, TranslationKey> = {
  empty: "notionPane.content.empty",
  "tab-changed": "notionPane.errors.tabChanged",
  unavailable: "notionPane.content.unavailable",
};

function NotionClipActionSelect({
  action,
  disabled,
  formContent,
  onChange,
}: {
  action: NotionClipAction;
  disabled: boolean;
  formContent: NotionFormContent;
  onChange: (action: NotionClipAction) => void;
}): React.JSX.Element {
  const id = useId();
  const triggerId = `${id}-trigger`;
  const descriptionId = `${id}-description`;
  const options = NOTION_CLIP_ACTIONS.map((value) => ({
    description: clipActionDescription(value, formContent),
    label: clipActionLabel(value),
    value,
  }));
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
    <Field htmlFor={triggerId} label={t("settings.notion.clipAction")}>
      <Select
        ariaDescribedBy={descriptionId}
        disabled={disabled}
        onValueChange={change}
        options={options}
        triggerId={triggerId}
        value={action}
      />
      <Hint id={descriptionId}>
        {clipActionDescription(action, formContent)}
      </Hint>
    </Field>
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
      formContent={notionFormContent(view.draft.form)}
      onChange={content.changeAction}
    />
  );
}

export function NotionClipContentNotice({
  content,
}: {
  content: NotionClipContentView;
}): React.JSX.Element | null {
  const { action, changeAction, plan, reselect, retry, state } = content;
  const switchToBookmark = useCallback(
    () => changeAction("bookmark"),
    [changeAction]
  );
  if (action === "bookmark") {
    return null;
  }
  return (
    <Stack spacing="small">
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
