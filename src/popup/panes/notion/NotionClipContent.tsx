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
import {
  clipActionDescription,
  clipActionLabel,
  contentEditLink,
  savesOnlyProperties,
} from "@/popup/panes/notion/notionFormContentSettings";
import {
  NOTION_CLIP_ACTIONS,
  type NotionClipAction,
  type NotionForm,
  type NotionFormContent,
  notionFormContent,
} from "@/schemas/notion";

type EditForm = (section?: NotionEditSection) => void;

const FAILURE_MESSAGE: Record<NotionContentFailure, TranslationKey> = {
  empty: "notionPane.content.empty",
  "tab-changed": "notionPane.errors.tabChanged",
  unavailable: "notionPane.content.unavailable",
};

export function NotionClipActionControl({
  content,
  disabled,
  form,
  onEdit,
  statusId,
}: {
  content: NotionClipContentView;
  disabled: boolean;
  form: NotionForm;
  onEdit: EditForm;
  statusId: string;
}): React.JSX.Element {
  const labelId = useId();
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
      <div className="notion-clip-action-row">
        <span className="notion-clip-action-label" id={labelId}>
          {t("settings.notion.clipAction")}
        </span>
        <div className="notion-clip-action-controls">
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
            labelledBy={labelId}
            name="clipAction"
            onValueChange={change}
            radioGroupClassName="mbu-radio-group notion-clip-action-group"
            value={action}
          />
          <NotionClipContentNotice
            content={content}
            disabled={disabled}
            formAction={form.clipAction}
            formContent={formContent}
            id={statusId}
            onEdit={onEdit}
            switchToBookmark={switchToBookmark}
          />
        </div>
      </div>
    </div>
  );
}

function NotionClipContentNotice({
  content,
  disabled,
  formAction,
  formContent,
  id,
  onEdit,
  switchToBookmark,
}: {
  content: NotionClipContentView;
  disabled: boolean;
  formAction: NotionClipAction;
  formContent: NotionFormContent;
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
              <Button onClick={reselect} type="button" variant="outline">
                {t("notionPane.reselectTab")}
              </Button>
            ) : null}
            {state.reason === "unavailable" ? (
              <Button onClick={retry} type="button" variant="outline">
                {t("notionPane.retry")}
              </Button>
            ) : null}
            <Button
              onClick={switchToBookmark}
              type="button"
              variant={state.reason === "empty" ? "outline" : "ghost"}
            >
              {t("notionPane.content.switchToBookmark")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
      {plan.needsBody && state.status === "ready" ? (
        <span className="mbu-visually-hidden" role="status">
          {t("notionPane.content.loaded")}
        </span>
      ) : null}
      {plan.blocked ||
      plan.blocks.length > 0 ||
      savesOnlyProperties(formContent) ? null : (
        <Hint>{t("notionPane.content.nothingToSave")}</Hint>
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
