import { parse } from "smol-toml";
import promptToml from "@/prompts/context_actions.toml";

const prompts = parse(promptToml);

function getPrompt(key: string): string {
  const value = prompts[key];
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/\r\n?/g, "\n");
}

export const SUMMARIZE_PROMPT = getPrompt("summarize_prompt");
export const TRANSLATE_JA_PROMPT = getPrompt("translate_ja_prompt");
export const CODE_REVIEW_PROMPT = getPrompt("code_review_prompt");
