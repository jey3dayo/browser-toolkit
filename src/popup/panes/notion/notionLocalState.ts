import { Result } from "@praha/byethrow";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionForm } from "@/schemas/notion";

export type NotionLocalState =
  | { status: "loading" | "error" }
  | { status: "ready"; token: string | null; forms: NotionForm[] | null };

export async function loadNotionLocalState(
  runtime: PopupRuntime
): Promise<NotionLocalState> {
  try {
    const [loaded, forms] = await Promise.all([
      runtime.storageLocalGet(["notionApiToken"]),
      sendNotionRequest(runtime, { action: "notionReadForms" }),
    ]);
    if (Result.isFailure(loaded)) {
      return { status: "error" };
    }
    const { notionApiToken } = loaded.value;
    const missingTokenValue = notionApiToken === undefined ? "" : null;
    return {
      forms: Result.isSuccess(forms) ? forms.value : null,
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
