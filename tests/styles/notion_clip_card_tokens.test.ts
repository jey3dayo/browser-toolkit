import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TOKENS = path.resolve(import.meta.dirname, "../../src/styles/tokens");
const MIN_TEXT_CONTRAST = 4.5;
const RULE = /([^{}]+)\{([^{}]*)\}/gu;
const DECLARATION = /([\w-]+):\s*([^;]+);/gu;
const VAR_REFERENCE = /^var\((--[\w-]+)\)$/u;
const HEX_COLOR = /^#[\da-f]{6}$/iu;
const COMMENT = /\/\*[\s\S]*?\*\//gu;
const THEMES = [
  { name: "dark", selector: ':root[data-theme="dark"]' },
  { name: "light", selector: ':root[data-theme="light"]' },
] as const;

type Declarations = Map<string, string>;

function read(file: string): string {
  return fs.readFileSync(path.join(TOKENS, file), "utf8").replace(COMMENT, "");
}

function declarationsOf(body: string): Declarations {
  return new Map(
    [...body.matchAll(DECLARATION)].map(([, name, value]) => [
      name,
      value.trim(),
    ])
  );
}

function rulesFor(css: string, selector: string): Declarations {
  const merged: Declarations = new Map();
  for (const [, list, body] of css.matchAll(RULE)) {
    const selectors = list.split(",").map((part) => part.trim());
    if (selectors.includes(selector)) {
      for (const [name, value] of declarationsOf(body)) {
        merged.set(name, value);
      }
    }
  }
  return merged;
}

function expectDeclaration(
  rule: Declarations,
  selector: string,
  property: string,
  value: string
): void {
  expect(
    rule.get(property),
    `${selector} { ${property} } in popup-notion-clip.css`
  ).toBe(value);
}

const primitives = declarationsOf(read("primitives.css"));
const semantic = read("semantic.css");
const clip = read("components/popup-notion-clip.css");

function themeToken(theme: (typeof THEMES)[number], token: string): string {
  const own = rulesFor(semantic, theme.selector).get(token);
  expect(own, `${token} for ${theme.selector} in semantic.css`).toBeDefined();
  const reference = VAR_REFERENCE.exec(own ?? "");
  const hex = reference ? primitives.get(reference[1]) : undefined;
  expect(
    hex,
    `${token} for ${theme.name} should resolve to a primitive color`
  ).toMatch(HEX_COLOR);
  return hex ?? "";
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
    const selector = ".notion-fields-card";
    const card = rulesFor(clip, selector);
    expectDeclaration(card, selector, "background", "var(--color-surface)");
    expectDeclaration(
      card,
      selector,
      "border",
      "1px solid var(--color-border-ui)"
    );
    expectDeclaration(card, selector, "border-radius", "var(--radius-lg)");
  });

  it("outlines the inputs inside the card with the shared UI border", () => {
    const selector = ".notion-fields-card";
    expectDeclaration(
      rulesFor(clip, selector),
      selector,
      "--input-border",
      "1px solid var(--color-border-ui)"
    );
  });

  it("sets the field labels in muted text and the required mark in text color", () => {
    const label = ".notion-fields > .field > .field-name";
    const mark = ".notion-field-label-mark";
    expectDeclaration(
      rulesFor(clip, label),
      label,
      "color",
      "var(--color-text-muted)"
    );
    expectDeclaration(
      rulesFor(clip, label),
      label,
      "font-size",
      "var(--font-size-sm)"
    );
    expectDeclaration(rulesFor(clip, mark), mark, "color", "var(--color-text)");
  });

  describe.each(THEMES)("$name", (theme) => {
    const ground = themeToken(theme, "--color-bg");
    const card = themeToken(theme, "--color-surface");
    const input = themeToken(theme, "--color-surface-2");
    const muted = themeToken(theme, "--color-text-muted");

    it("tells the ground, the card and the input fill apart", () => {
      expect(new Set([ground, card, input]).size).toBe(3);
    });

    it("keeps muted labels readable on the card and on the ground", () => {
      expect(contrast(muted, card)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      expect(contrast(muted, ground)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
    });
  });
});
