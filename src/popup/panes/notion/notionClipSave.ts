import { Result } from "@praha/byethrow";
import {
  type NotionClipDraft,
  readNotionClipSchema,
  updateNotionClipSchema,
} from "@/popup/panes/notion/notionClipInput";
import {
  type ClipView,
  couldBeSchemaChange,
  type EditingClip,
  editingClipAfterFailure,
  type LocalClipState,
  preserveUnknownOutcome,
} from "@/popup/panes/notion/notionClipState";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionCreatePageResult, NotionError } from "@/schemas/notion";

export type TokenGuard = () => Promise<
  Result.Result<string, "storage" | "token-missing">
>;

export async function restoreSchemaAfterFailure(
  runtime: PopupRuntime,
  draft: NotionClipDraft,
  error: NotionError,
  guardToken: TokenGuard,
  reload: () => Promise<LocalClipState>
): Promise<NotionClipDraft> {
  if (error.kind === "token-missing") {
    await guardToken();
  } else if (error.kind === "stale-form" || error.kind === "stale-connection") {
    await reload();
  } else if (couldBeSchemaChange(error)) {
    const schema = await readNotionClipSchema(runtime, draft.form, true);
    if (Result.isSuccess(schema)) {
      return updateNotionClipSchema(draft, draft.form, schema.value);
    }
  }
  return draft;
}

export async function resolveClipSave(
  result: Result.Result<NotionCreatePageResult, NotionError>,
  view: EditingClip,
  truncated: boolean,
  recoverSchema: (error: NotionError) => Promise<NotionClipDraft>,
  recoveryError?: NotionError
): Promise<ClipView> {
  if (Result.isSuccess(result)) {
    if ("existing" in result.value) {
      return {
        draft: view.draft,
        existing: result.value,
        initialInput: view.initialInput,
        screen: "editing",
      };
    }
    return {
      form: view.draft.form,
      page: result.value,
      screen: "saved",
      truncated,
    };
  }
  const { error } = result;
  const draft = await recoverSchema(error);
  return editingClipAfterFailure(
    view,
    draft,
    preserveUnknownOutcome(error, recoveryError)
  );
}
