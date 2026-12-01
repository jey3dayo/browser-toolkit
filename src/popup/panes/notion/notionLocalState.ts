import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import { type NotionForm, NotionLastFormIdSchema } from "@/schemas/notion";

export type NotionLocalState =
  | { status: "loading" | "error" }
  | {
      status: "ready";
      token: string | null;
      forms: NotionForm[] | null;
      lastFormId: string | undefined;
    };

export async function loadNotionLocalState(
  runtime: PopupRuntime
): Promise<NotionLocalState> {
  try {
    const [loaded, forms] = await Promise.all([
      runtime.storageLocalGet(["notionApiToken", "notionLastFormId"]),
      sendNotionRequest(runtime, { action: "notionReadForms" }),
    ]);
    if (Result.isFailure(loaded)) {
      return { status: "error" };
    }
    const { notionApiToken, notionLastFormId } = loaded.value;
    const missingTokenValue = notionApiToken === undefined ? "" : null;
    const lastFormId = safeParse(NotionLastFormIdSchema, notionLastFormId);
    return {
      forms: Result.isSuccess(forms) ? forms.value : null,
      lastFormId: lastFormId.success ? lastFormId.output : undefined,
      status: "ready",
      token:
        typeof notionApiToken === "string"
          ? notionApiToken.trim()
          : missingTokenValue,
    };
  } catch {
    return { status: "error" };
  }
}

export async function rememberNotionForm(
  runtime: PopupRuntime,
  formId: string
): Promise<boolean> {
  try {
    return Result.isSuccess(
      await runtime.storageLocalSet({ notionLastFormId: formId })
    );
  } catch {
    return false;
  }
}
