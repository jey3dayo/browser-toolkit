import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vite-plus/test";

const dirname =
  typeof import.meta.dirname === "undefined"
    ? path.dirname(fileURLToPath(import.meta.url))
    : import.meta.dirname;
const projectRoot = path.join(dirname, "..", "..");

const CHAT_COMPOSER_FOCUS_RING_REGEX =
  /\.mbu-overlay-chat-input-row:has\(\.mbu-overlay-chat-input:focus-visible\)\s*\{\s*outline:\s*var\(--focus-ring\)/;

type WebAccessibleEntry = { resources?: string[] };
type Manifest = {
  web_accessible_resources?: WebAccessibleEntry[];
};

const SHADOW_UI_STYLESHEETS = [
  "dist/styles/tokens/primitives.css",
  "dist/styles/tokens/semantic.css",
  "dist/styles/tokens/components.css",
] as const;

describe("UI styles wiring", () => {
  it("lists ShadowRoot styles as web_accessible_resources", () => {
    const manifestPath = path.join(projectRoot, "manifest.json");
    const manifest = JSON.parse(
      fs.readFileSync(manifestPath, "utf8")
    ) as Manifest;

    const resources = new Set(
      (manifest.web_accessible_resources ?? []).flatMap(
        (entry) => entry.resources ?? []
      )
    );

    for (const cssPath of SHADOW_UI_STYLESHEETS) {
      expect(resources).toContain(cssPath);
    }
  });

  it("keeps overlay chat input keyboard focus visible", () => {
    const overlayChatCss = fs.readFileSync(
      path.join(projectRoot, "src/styles/tokens/components/overlay-chat.css"),
      "utf8"
    );

    expect(overlayChatCss).toMatch(CHAT_COMPOSER_FOCUS_RING_REGEX);
    expect(overlayChatCss).not.toContain("outline: none");
  });
});
