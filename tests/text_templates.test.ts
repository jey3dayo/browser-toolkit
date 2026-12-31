import { describe, expect, it } from "vite-plus/test";
import { generateTemplateId } from "@/text_templates";

const SLUG_HASH_PATTERN = /^template:[a-z0-9-]+-[0-9a-f]{8}$/;
const LGTM_PATTERN = /^template:lgtm-/;
const GREPTILEAI_REVIEW_PATTERN = /^template:greptileai-review-/;
const CODE_REVIEW_PATTERN = /^template:code-review-/;

describe("generateTemplateId", () => {
  it("generates slug with hash suffix for ASCII titles", () => {
    const id1 = generateTemplateId("LGTM");
    const id2 = generateTemplateId("greptileai review");
    const id3 = generateTemplateId("Code Review");

    expect(id1).toMatch(SLUG_HASH_PATTERN);
    expect(id2).toMatch(SLUG_HASH_PATTERN);
    expect(id3).toMatch(SLUG_HASH_PATTERN);

    expect(id1).toMatch(LGTM_PATTERN);
    expect(id2).toMatch(GREPTILEAI_REVIEW_PATTERN);
    expect(id3).toMatch(CODE_REVIEW_PATTERN);
  });
});
