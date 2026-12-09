import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TOKENS = path.resolve(import.meta.dirname, "../../src/styles/tokens");
const MIN_TEXT_CONTRAST = 4.5;
const DECLARATION = /([\w-]+):\s*([^;]+);/gu;
const VAR_REFERENCE = /^var\((--[\w-]+)\)$/u;
const THEMES = {
  dark: ':root:not([data-theme]),\n:root[data-theme="dark"],\n:host(:not([data-theme])),\n:host([data-theme="dark"])',
  light: ':root[data-theme="light"],\n:host([data-theme="light"])',
} as const;

function read(file: string): string {
  return fs.readFileSync(path.join(TOKENS, file), "utf8");
}

function declarationsOf(css: string): Map<string, string> {
  return new Map(
    [...css.matchAll(DECLARATION)].map(([, name, value]) => [
      name,
      value.trim(),
    ])
  );
}

function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  if (start === -1) {
    throw new Error(`Missing rule: ${selector}`);
  }
  return css.slice(css.indexOf("{", start), css.indexOf("}", start));
}

const primitives = declarationsOf(read("primitives.css"));
const semantic = read("semantic.css");
const clip = read("components/popup-notion-clip.css");

function themeToken(theme: keyof typeof THEMES, token: string): string {
  const own = declarationsOf(ruleBody(semantic, THEMES[theme])).get(token);
  if (own === undefined) {
    throw new Error(`${token} is not set for ${theme}`);
  }
  const reference = VAR_REFERENCE.exec(own);
  const hex = reference ? primitives.get(reference[1]) : undefined;
  if (hex === undefined) {
    throw new Error(`${token} does not resolve to a primitive`);
  }
  return hex;
}

function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const channel = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.039_28
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string): number {
  const [light, dark] = [luminance(first), luminance(second)].sort(
    (a, b) => b - a
  );
  return (light + 0.05) / (dark + 0.05);
}

describe("Notion clip card surfaces", () => {
  it("puts the field card on --color-surface with the shared UI border", () => {
    const card = declarationsOf(ruleBody(clip, ".notion-fields-card"));
    expect(card.get("background")).toBe("var(--color-surface)");
    expect(card.get("border")).toBe("1px solid var(--color-border-ui)");
    expect(card.get("border-radius")).toBe("var(--radius-lg)");
  });

  it("sets the field labels in muted text", () => {
    const label = declarationsOf(
      ruleBody(clip, ".notion-fields > .field > .field-name")
    );
    expect(label.get("color")).toBe("var(--color-text-muted)");
    expect(label.get("font-size")).toBe("var(--font-size-sm)");
  });

  describe.each(Object.keys(THEMES) as (keyof typeof THEMES)[])(
    "%s",
    (theme) => {
      const ground = themeToken(theme, "--color-bg");
      const card = themeToken(theme, "--color-surface");
      const input = themeToken(theme, "--color-surface-2");
      const muted = themeToken(theme, "--color-text-muted");

      it("tells the ground, the card and the input fill apart", () => {
        expect(new Set([ground, card, input]).size).toBe(3);
      });

      it("keeps muted labels readable on the card and on the ground", () => {
        expect(contrast(muted, card)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
        expect(contrast(muted, ground)).toBeGreaterThanOrEqual(
          MIN_TEXT_CONTRAST
        );
      });
    }
  );
});
