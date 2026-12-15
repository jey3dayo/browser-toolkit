import {
  CODE_REVIEW_PROMPT,
  SUMMARIZE_PROMPT,
  TRANSLATE_JA_PROMPT,
} from "@/prompts/context_actions";
import { isRecord } from "@/utils/guards";
import { normalizeOptionalText } from "@/utils/text";

export type ContextActionKind = "text" | "event";

export type ContextAction = {
  id: string;
  title: string;
  kind: ContextActionKind;
  prompt: string;
};

export const DEFAULT_CONTEXT_ACTIONS: ContextAction[] = [
  {
    id: "builtin:summarize",
    kind: "text",
    prompt: SUMMARIZE_PROMPT,
    title: "要約",
  },
  {
    id: "builtin:translate-ja",
    kind: "text",
    prompt: TRANSLATE_JA_PROMPT,
    title: "日本語に翻訳",
  },
  {
    id: "builtin:code-review",
    kind: "text",
    prompt: CODE_REVIEW_PROMPT,
    title: "コードレビュー",
  },
];

function coerceContextAction(value: unknown): ContextAction | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = normalizeOptionalText(value.id);
  const title = normalizeOptionalText(value.title);
  if (!(id && title)) {
    return null;
  }
  const prompt = typeof value.prompt === "string" ? value.prompt : "";
  switch (value.kind) {
    case "event":
    case "text":
      return { id, kind: value.kind, prompt, title };
    default:
      return null;
  }
}

export function normalizeContextActions(value: unknown): ContextAction[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const actions: ContextAction[] = [];
  for (const item of value) {
    const action = coerceContextAction(item);
    if (action && action.id !== "builtin:calendar") {
      actions.push(action);
    }
  }
  return actions;
}
