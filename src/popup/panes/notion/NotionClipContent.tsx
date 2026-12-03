import { useCallback, useEffect, useId, useRef } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { RadioFieldset } from "@/components/shared/RadioFieldset";
import { Hint } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import type { NotionEditSection } from "@/popup/panes";
import type {
  NotionClipContentView,
  NotionContentFailure,
} from "@/popup/panes/notion/notionClipPlan";
import type { ClipView } from "@/popup/panes/notion/notionClipState";
import {
  clipActionDescription,
  clipActionLabel,
  contentEditLink,
} from "@/popup/panes/notion/notionFormContentSettings";
import {
  NOTION_CLIP_ACTIONS,
  type NotionClipAction,
  type NotionForm,
  notionFormContent,
} from "@/schemas/notion";

type EditForm = (section?: NotionEditSection) => void;

const FAILURE_MESSAGE: Record<NotionContentFailure, TranslationKey> = {
  empty: "notionPane.content.empty",
  "tab-changed": "notionPane.errors.tabChanged",
  unavailable: "notionPane.content.unavailable",
};

function NotionClipActionGroup({
  content,
  disabled,
  form,
  onEdit,
}: {
  content: NotionClipContentView;
  disabled: boolean;
  form: NotionForm;
  onEdit: EditForm;
}): React.JSX.Element {
  const statusId = useId();
  const formContent = notionFormContent(form);
  const { action, changeAction } = content;
  const container = useRef<HTMLDivElement>(null);
  const focusSelectedRequested = useRef(false);
  const change = useCallback(
    (value: string) => {
      const next = NOTION_CLIP_ACTIONS.find((candidate) => candidate === value);
      if (next) {
        changeAction(next);
      }
    },
    [changeAction]
  );
  const switchToBookmark = useCallback(() => {
    focusSelectedRequested.current = !disabled;
    changeAction("bookmark");
  }, [changeAction, disabled]);
  useEffect(() => {
    if (action === "bookmark" && focusSelectedRequested.current) {
      focusSelectedRequested.current = false;
      container.current
        ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
        ?.focus();
    }
  }, [action]);
  return (
    <div className="notion-clip-action" ref={container}>
      <RadioFieldset
        describedBy={action === "bookmark" ? undefined : statusId}
        disabled={disabled}
        groups={[
          {
            className: "notion-clip-action-options",
            options: NOTION_CLIP_ACTIONS.map((value) => ({
              description: clipActionDescription(value, formContent),
              label: clipActionLabel(value),
              value,
            })),
          },
        ]}
        legend={t("settings.notion.clipAction")}
        name="clipAction"
        onValueChange={change}
        radioGroupClassName="mbu-radio-group notion-clip-action-group"
        value={action}
      />
      <NotionClipContentNotice
        content={content}
        disabled={disabled}
        formAction={form.clipAction}
        id={statusId}
        onEdit={onEdit}
        switchToBookmark={switchToBookmark}
      />
    </div>
  );
}

export function NotionClipActionControl({
  content,
  onEdit,
  view,
}: {
  content: NotionClipContentView;
  onEdit: EditForm;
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
    <NotionClipActionGroup
      content={content}
      disabled={Boolean(view.busy)}
      form={view.draft.form}
      onEdit={onEdit}
    />
  );
}

function NotionClipContentNotice({
  content,
  disabled,
  formAction,
  id,
  onEdit,
  switchToBookmark,
}: {
  content: NotionClipContentView;
  disabled: boolean;
  formAction: NotionClipAction;
  id: string;
  onEdit: EditForm;
  switchToBookmark: () => void;
}): React.JSX.Element | null {
  const { action, plan, reselect, retry, state } = content;
  const { label, section } = contentEditLink(formAction);
  const edit = useCallback(() => onEdit(section), [onEdit, section]);
  if (action === "bookmark") {
    return null;
  }
  return (
    <Stack className="notion-clip-status" id={id} spacing="small">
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
      <Button
        className="notion-clip-edit-link"
        disabled={disabled}
        onClick={edit}
        size="small"
        type="button"
        variant="ghost"
      >
        {label}
      </Button>
    </Stack>
  );
}
