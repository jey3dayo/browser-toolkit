import {
  type ComponentProps,
  useCallback,
  useEffect,
  useId,
  useRef,
} from "react";
import { t } from "@/i18n";
import type { NotionEditSection, PaneSurface } from "@/popup/panes";
import {
  contentBlockReason,
  NotionClipActionControl,
} from "@/popup/panes/notion/NotionClipContent";
import { NotionEditor } from "@/popup/panes/notion/NotionEditor";
import { NotionExistingPagesNotice } from "@/popup/panes/notion/NotionExistingPages";
import type { DestinationState } from "@/popup/panes/notion/NotionRecovery";
import { canUseNotionUrlColumn } from "@/popup/panes/notion/notionClipInput";
import type { NotionClipContentView } from "@/popup/panes/notion/notionClipPlan";
import type { EditingClip } from "@/popup/panes/notion/useNotionClip";
import type {
  NotionCreatePageInput,
  NotionError,
  NotionExistingPage,
} from "@/schemas/notion";

type NotionClipEditorProps = {
  active: EditingClip;
  changed: boolean;
  content: NotionClipContentView;
  dirty: boolean;
  hasForm: boolean;
  headingId: string;
  isActive: boolean;
  localUnavailable: boolean;
  destinationFailure?: NotionError;
  destinationState: DestinationState;
  retryDestination: () => void;
  surface: PaneSurface;
  titleRef: React.Ref<HTMLInputElement>;
  changeInput: (input: NotionCreatePageInput) => void;
  createOption: ComponentProps<typeof NotionEditor>["createOption"];
  dismissExisting: () => void;
  editForm: (section?: NotionEditSection) => void;
  manageForms: () => void;
  destinationUrl?: string;
  openDestination: (url: string) => void;
  openExisting: (page: NotionExistingPage) => void;
  overwrite: () => void;
  openTokenSettings: () => void;
  refreshForm: () => void;
  save: () => void;
};

function editorIssue(
  active: EditingClip,
  changed: boolean,
  localUnavailable: boolean,
  destinationState: DestinationState,
  destinationFailure: NotionError | undefined
): NotionError | undefined {
  if (active.existing && active.error?.kind === "unknown-outcome") {
    return active.error;
  }
  if (changed) {
    return { kind: "stale-form" };
  }
  if (localUnavailable) {
    return { kind: "storage" };
  }
  if (destinationState === "token-missing") {
    return { kind: "token-missing" };
  }
  if (destinationState === "failed" && destinationFailure) {
    return destinationFailure;
  }
  if (
    destinationState === "unavailable" ||
    !canUseNotionUrlColumn(active.draft)
  ) {
    return { kind: "unavailable-destination" };
  }
  return active.error;
}

function useNotionSaveFocus(
  save: () => void,
  busy: boolean,
  hasError: boolean,
  isActive: boolean
) {
  const activeFocus = useRef<HTMLElement | null>(null);
  const saveButton = useRef<HTMLElement | null>(null);
  const submit = useCallback(() => {
    const { activeElement } = document;
    activeFocus.current =
      activeElement instanceof window.HTMLElement ? activeElement : null;
    save();
  }, [save]);

  useEffect(() => {
    if (!isActive || busy || !activeFocus.current) {
      return;
    }
    const previous = activeFocus.current;
    activeFocus.current = null;
    if (hasError) {
      (previous.isConnected ? previous : saveButton.current)?.focus();
    }
  }, [busy, hasError, isActive]);

  return { saveButton, submit };
}

function shouldRetryDestination(
  state: DestinationState,
  error?: NotionError
): boolean {
  return (
    state === "failed" ||
    error?.kind === "stale-connection" ||
    (state === "unavailable" && error?.kind === "unavailable-destination")
  );
}

export function NotionClipEditor({
  active,
  changed,
  content,
  destinationFailure,
  destinationState,
  destinationUrl,
  dirty,
  hasForm,
  headingId,
  isActive,
  localUnavailable,
  changeInput,
  createOption,
  dismissExisting,
  editForm,
  manageForms,
  openDestination,
  openExisting,
  openTokenSettings,
  overwrite,
  refreshForm,
  retryDestination,
  save,
  surface,
  titleRef,
}: NotionClipEditorProps): React.JSX.Element {
  const { busy, draft } = active;
  const contentReasonId = useId();
  const blocked =
    changed ||
    localUnavailable ||
    destinationState !== "resolved" ||
    !canUseNotionUrlColumn(draft) ||
    content.plan.blocked;
  const error = editorIssue(
    active,
    changed,
    localUnavailable,
    destinationState,
    destinationFailure
  );
  const issueKind = error?.kind;
  const showRefresh =
    (changed && hasForm) ||
    destinationState === "failed" ||
    issueKind === "not-found" ||
    issueKind === "forbidden" ||
    issueKind === "unavailable-destination" ||
    issueKind === "stale-connection" ||
    localUnavailable;

  const reloadsForm =
    changed || issueKind === "conflict" || issueKind === "stale-form";
  const retryEditor = shouldRetryDestination(destinationState, error)
    ? retryDestination
    : refreshForm;

  const { saveButton, submit } = useNotionSaveFocus(
    save,
    Boolean(busy),
    Boolean(error),
    isActive
  );

  if (active.existing) {
    return (
      <NotionExistingPagesNotice
        blocked={blocked}
        bodyKept={content.plan.needsBody}
        busy={busy}
        contentReason={contentBlockReason(content)}
        destinationUrl={destinationUrl ?? draft.schema.databaseUrl}
        error={error}
        found={active.existing}
        isActive={isActive}
        onBack={dismissExisting}
        onOpen={openExisting}
        onOpenDestination={openDestination}
        onOverwrite={overwrite}
        recovery={{
          manageForms,
          openTokenSettings,
          retry: showRefresh || reloadsForm ? retryEditor : undefined,
          retryLabel: reloadsForm ? t("notionPane.reloadForm") : undefined,
        }}
        rejection={active.rejection}
      />
    );
  }

  return (
    <NotionEditor
      active={active}
      blocked={blocked}
      changed={changed}
      clipAction={
        <NotionClipActionControl
          content={content}
          disabled={Boolean(busy)}
          form={draft.form}
          onEdit={editForm}
          reasonId={contentReasonId}
        />
      }
      destinationState={destinationState}
      dirty={dirty}
      error={error}
      headingId={headingId}
      changeInput={changeInput}
      contentReasonId={content.plan.blocked ? contentReasonId : undefined}
      createOption={createOption}
      manageForms={manageForms}
      openTokenSettings={openTokenSettings}
      retry={showRefresh ? retryEditor : undefined}
      saveButton={saveButton}
      submit={submit}
      surface={surface}
      titleRef={titleRef}
    />
  );
}
