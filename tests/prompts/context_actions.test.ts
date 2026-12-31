import { describe, expect, it } from "vite-plus/test";
import {
  CODE_REVIEW_PROMPT,
  SUMMARIZE_PROMPT,
  TRANSLATE_JA_PROMPT,
} from "@/prompts/context_actions";

describe("context action prompts", () => {
  it("loads code review prompt from TOML", () => {
    expect(CODE_REVIEW_PROMPT).toContain("{{text}}");
  });

  it.each([
    ["summarize", SUMMARIZE_PROMPT],
    ["translate", TRANSLATE_JA_PROMPT],
  ])("loads the %s prompt with a place for the source text", (_, prompt) => {
    expect(prompt).toContain("{{text}}");
  });
});
