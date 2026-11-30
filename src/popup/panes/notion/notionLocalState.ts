import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import type { PopupRuntime } from "@/popup/runtime";
import { type NotionForm, NotionFormsSchema } from "@/schemas/notion";

export type NotionLocalState =
  | { status: "loading" | "error" }
  | { status: "ready"; token: string | null; forms: NotionForm[] | null };

export async function loadNotionLocalState(
  runtime: PopupRuntime
): Promise<NotionLocalState> {
  try {
    const loaded = await runtime.storageLocalGet([
      "notionApiToken",
      "notionForms",
    ]);
    if (Result.isFailure(loaded)) {
      return { status: "error" };
    }
    const { notionApiToken, notionForms } = loaded.value;
    const missingTokenValue = notionApiToken === undefined ? "" : null;
    const forms = safeParse(
      NotionFormsSchema,
      notionForms === undefined ? [] : notionForms
    );
    return {
      forms: forms.success ? forms.output : null,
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
