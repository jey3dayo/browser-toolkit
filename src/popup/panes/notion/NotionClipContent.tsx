import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
} from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { RadioFieldset } from "@/components/shared/RadioFieldset";
import { Hint } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import type { NotionEditSection } from "@/popup/panes";
import {
  clipContentExcerpt,
  type NotionClipContentView,
  type NotionContentFailure,
  type NotionContentState,
} from "@/popup/panes/notion/notionClipPlan";
import {
  clipActionLabel,
  contentEditLink,
} from "@/popup/panes/notion/notionFormContentSettings";
import {
  NOTION_CLIP_ACTIONS,
  type NotionClipAction,
  type NotionForm,
} from "@/schemas/notion";

type EditForm = (section?: NotionEditSection) => void;

export const ShowNotionClipSource = createContext(false);

const FAILURE_MESSAGE: Record<NotionContentFailure, TranslationKey> = {
  empty: "notionPane.content.empty",
  "tab-changed": "notionPane.errors.tabChanged",
  unavailable: "notionPane.content.unavailable",
};

export type NotionContentReason = { failed: boolean; key: TranslationKey };

export function contentBlockReason({
  action,
  plan,
  state,
}: NotionClipContentView): NotionContentReason | undefined {
  if (action === "bookmark" || !plan.needsBody) {
    return undefined;
  }
  if (state.status === "failed") {
    return { failed: true, key: FAILURE_MESSAGE[state.reason] };
  }
  if (state.status === "idle" || state.status === "loading") {
    return { failed: false, key: "notionPane.content.loading" };
  }
  return undefined;
}

export function NotionClipActionControl({
  content,
  disabled,
  form,
  onEdit,
  reasonId,
}: {
  content: NotionClipContentView;
  disabled: boolean;
  form: NotionForm;
  onEdit: EditForm;
  reasonId: string;
}): React.JSX.Element {
  const labelId = useId();
  const { action, changeAction, tab } = content;
  const showSource = use(ShowNotionClipSource);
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
      {showSource && tab?.url ? (
        <Hint className="notion-clip-source">
          {tab.title
            ? t("settings.notion.clipSource", {
                title: tab.title,
                url: tab.url,
              })
            : t("settings.notion.clipSourceWithoutTitle", { url: tab.url })}
        </Hint>
      ) : null}
      <div className="notion-clip-action-row">
        <span className="notion-clip-action-label" id={labelId}>
          {t("settings.notion.clipAction")}
        </span>
        <div className="notion-clip-action-controls">
          <RadioFieldset
            describedBy={hasReason(content) ? reasonId : undefined}
            disabled={disabled}
            groups={[
              {
                className: "notion-clip-action-options",
                options: NOTION_CLIP_ACTIONS.map((value) => ({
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
            onEdit={onEdit}
            reasonId={reasonId}
            switchToBookmark={switchToBookmark}
          />
        </div>
      </div>
    </div>
  );
}

function hasReason({ action, plan, state }: NotionClipContentView): boolean {
  return action !== "bookmark" && plan.needsBody && state.status !== "ready";
}

function bodyStatus(state: NotionContentState): string {
  if (state.status === "ready") {
    return t("notionPane.content.loaded");
  }
  return state.status === "failed" ? "" : t("notionPane.content.loading");
}

function NotionClipBodyFrame({
  excerpt,
  loading,
}: {
  excerpt: string | undefined;
  loading: boolean;
}): React.JSX.Element | null {
  if (!(loading || excerpt)) {
    return null;
  }
  return (
    <div className="notion-clip-body-frame">
      {loading ? (
        <div aria-hidden="true">
          <ProgressStatus label={t("notionPane.content.loading")} standalone />
        </div>
      ) : null}
      {excerpt ? (
        <div className="notion-clip-excerpt">
          <span className="mbu-visually-hidden">
            {t("notionPane.content.excerpt")}
          </span>
          <p className="notion-clip-excerpt-text">{excerpt}</p>
        </div>
      ) : null}
    </div>
  );
}

function NotionClipContentNotice({
  content,
  disabled,
  formAction,
  onEdit,
  reasonId,
  switchToBookmark,
}: {
  content: NotionClipContentView;
  disabled: boolean;
  formAction: NotionClipAction;
  onEdit: EditForm;
  reasonId: string;
  switchToBookmark: () => void;
}): React.JSX.Element | null {
  const { action, plan, reselect, retry, state } = content;
  const { label, section } = contentEditLink(formAction);
  const edit = useCallback(() => onEdit(section), [onEdit, section]);
  const reselectTarget = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) =>
      reselect(event.currentTarget),
    [reselect]
  );
  if (action === "bookmark") {
    return null;
  }
  const nothingToSave = !(plan.blocked || plan.blocks.length > 0);
  const announcement = [
    plan.needsBody ? bodyStatus(state) : "",
    nothingToSave ? t("notionPane.content.nothingToSave") : "",
  ]
    .filter(Boolean)
    .join(" ");
  const loading =
    plan.needsBody && (state.status === "idle" || state.status === "loading");
  const failed = state.status === "failed" && plan.needsBody;
  const excerpt = plan.needsBody ? clipContentExcerpt(state) : undefined;
  const editLink = (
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
  );
  return (
    <Stack
      className="notion-clip-status"
      data-failed={failed || undefined}
      spacing="small"
    >
      <span
        className="mbu-visually-hidden"
        id={loading ? reasonId : undefined}
        role="status"
      >
        {announcement}
      </span>
      <NotionClipBodyFrame excerpt={excerpt} loading={loading} />
      {failed ? (
        <Stack spacing="small">
          <p className="notion-error-message" id={reasonId} role="alert">
            {t(FAILURE_MESSAGE[state.reason])}
          </p>
          <ButtonRow>
            {state.reason === "tab-changed" ? (
              <Button
                disabled={disabled}
                onClick={reselectTarget}
                type="button"
                variant="outline"
              >
                {t("notionPane.reselectTab")}
              </Button>
            ) : null}
            {state.reason === "unavailable" ? (
              <Button onClick={retry} type="button" variant="outline">
                {t("notionPane.retry")}
              </Button>
            ) : null}
            <Button
              disabled={disabled}
              onClick={switchToBookmark}
              type="button"
              variant="outline"
            >
              {t("notionPane.content.switchToBookmark")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
      {nothingToSave ? (
        <Hint aria-hidden="true">{t("notionPane.content.nothingToSave")}</Hint>
      ) : null}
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
      {editLink}
    </Stack>
  );
}
