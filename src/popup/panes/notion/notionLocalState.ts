import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import {
  type NotionForm,
  NotionLastFormIdSchema,
  type NotionSiteForm,
  NotionSiteFormsSchema,
} from "@/schemas/notion";

export type NotionLocalState =
  | { status: "loading" | "error" }
  | {
      status: "ready";
      token: string | null;
      forms: NotionForm[] | null;
      lastFormId: string | undefined;
      siteForms: NotionSiteForm[];
    };

export async function loadNotionLocalState(
  runtime: PopupRuntime
): Promise<NotionLocalState> {
  try {
    const [loaded, forms] = await Promise.all([
      runtime.storageLocalGet([
        "notionApiToken",
        "notionLastFormId",
        "notionSiteForms",
      ]),
      sendNotionRequest(runtime, { action: "notionReadForms" }),
    ]);
    if (Result.isFailure(loaded)) {
      return { status: "error" };
    }
    const { notionApiToken, notionLastFormId, notionSiteForms } = loaded.value;
    const missingTokenValue = notionApiToken === undefined ? "" : null;
    const lastFormId = safeParse(NotionLastFormIdSchema, notionLastFormId);
    const siteForms = safeParse(NotionSiteFormsSchema, notionSiteForms ?? []);
    return {
      forms: Result.isSuccess(forms) ? forms.value : null,
      lastFormId: lastFormId.success ? lastFormId.output : undefined,
      siteForms: siteForms.success ? siteForms.output : [],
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
