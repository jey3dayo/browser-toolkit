import { Result } from "@praha/byethrow";
import type { AiResult } from "@/ai/error-kind";
import { type AiSettings, loadAiSettings } from "@/ai/settings";
import { storageLocalGetTyped } from "@/background/storage";
import type { SummaryTarget } from "@/background/types";

const MAX_INPUT_CHARS = 20_000;

export function clipInputText(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.length <= MAX_INPUT_CHARS) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_INPUT_CHARS)}\n\n(以下略)`;
}

function buildTitleUrlMeta(
  target: SummaryTarget,
  options?: { includeMissing?: boolean }
): string {
  const title = target.title?.trim() || "";
  const url = target.url?.trim() || "";

  if (!(title || url)) {
    return "";
  }

  if (options?.includeMissing) {
    return `\n\n---\nタイトル: ${title || "-"}\nURL: ${url || "-"}`;
  }

  const metaLines: string[] = [];
  if (title) {
    metaLines.push(`タイトル: ${title}`);
  }
  if (url) {
    metaLines.push(`URL: ${url}`);
  }
  return metaLines.length > 0 ? `\n\n---\n${metaLines.join("\n")}` : "";
}

export function applyTemplateVariables(
  template: string,
  variables: Record<string, string>
): string {
  let rendered = template;
  for (const [key, value] of Object.entries(variables)) {
    rendered = rendered.split(`{{${key}}}`).join(value);
  }
  return rendered;
}

export function buildTemplateVariables(
  target: SummaryTarget,
  text: string
): Record<string, string> {
  return {
    source: target.source,
    text,
    title: target.title ?? "",
    url: target.url ?? "",
  };
}

export type PreparedAiInput = {
  settings: AiSettings;
  clippedText: string;
  meta: string;
};

export async function prepareAiInput(params: {
  target: SummaryTarget;
  missingTextMessage: string;
  includeMissingMeta?: boolean;
}): Promise<AiResult<PreparedAiInput>> {
  const storage = await storageLocalGetTyped([
    "aiProvider",
    "aiModel",
    "aiCustomPrompt",
    "openaiApiToken",
    "anthropicApiToken",
    "zaiApiToken",
    "openaiModel",
    "openaiCustomPrompt",
    "chatgptCredentials",
  ]);
  const settingsResult = loadAiSettings(storage);
  if (Result.isFailure(settingsResult)) {
    return settingsResult;
  }
  const settings = settingsResult.value;

  const clippedText = clipInputText(params.target.text);
  if (!clippedText) {
    return Result.fail(params.missingTextMessage);
  }

  const meta = buildTitleUrlMeta(params.target, {
    includeMissing: params.includeMissingMeta,
  });

  return Result.succeed({ clippedText, meta, settings });
}

export function buildSystemMessage(
  baseContent: string,
  customPrompt?: string,
  extraInstruction?: string
): string {
  const parts = [baseContent];

  if (customPrompt?.trim()) {
    parts.push(`\n\nユーザーの追加指示:\n${customPrompt.trim()}`);
  }

  if (extraInstruction?.trim()) {
    parts.push(`\n\nこのアクションの追加指示:\n${extraInstruction.trim()}`);
  }

  return parts.join("").trim();
}
