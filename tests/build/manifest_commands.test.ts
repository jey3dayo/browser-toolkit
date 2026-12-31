import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { NOTION_CLIP_COMMAND } from "@/schemas/notion_clip_launch";

const manifest: {
  commands?: Record<string, { suggested_key?: Record<string, string> }>;
} = JSON.parse(readFileSync("manifest.json", "utf8"));

describe("manifest commands", () => {
  it("declares the command the background listens for, with a suggested key", () => {
    expect(Object.keys(manifest.commands ?? {})).toEqual([NOTION_CLIP_COMMAND]);
    expect(
      manifest.commands?.[NOTION_CLIP_COMMAND]?.suggested_key?.default
    ).toMatch(/^(Ctrl|Alt)\+/);
  });
});
