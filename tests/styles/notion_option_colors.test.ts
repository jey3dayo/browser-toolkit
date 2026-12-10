import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NOTION_OPTION_COLORS } from "@/schemas/notion";

const TOKENS = path.resolve(import.meta.dirname, "../../src/styles/tokens");
const MIN_TEXT_CONTRAST = 4.5;
const MIN_DOT_CONTRAST = 3;
const MIN_GRAY_SEPARATION = 1.2;
const DECLARATION = /(--[\w-]+):\s*([^;]+);/gu;
const WHITESPACE = /\s+/gu;
const VAR_REFERENCE = /^var\((--[\w-]+)\)$/u;
const LIGHT_DARK_PAIR =
  /^light-dark\( ?(var\(--[\w-]+\)), (var\(--[\w-]+\)) ?\)$/u;
const DOT_SIZE_RULE =
  /inline-size: var\(--notion-option-dot-size\);\s*block-size: var\(--notion-option-dot-size\)/u;
const FORCED_COLORS_BLOCK =
  /@media \(forced-colors: active\) \{([\s\S]*?\n\})\n/u;
const OPTION_OUTLINE =
  /\.chip-option \{[^}]*outline: 1px solid CanvasText;[^}]*box-shadow: none;/u;
const OPTION_DOT =
  /\.option-dot \{[^}]*forced-color-adjust: none;[^}]*background: CanvasText;/u;
const PIXELS = /^\d+px$/u;
const RAW_HEX = /#[\da-f]{3,8}/iu;
const COLORS = NOTION_OPTION_COLORS.filter((color) => color !== "default");
const THEMES = ["light", "dark"] as const;
const THEME_BLOCK = /([^{}]+)\{([^{}]*)\}/gu;
const THEME_SELECTORS = {
  dark: ':root[data-theme="dark"]',
  light: ':root[data-theme="light"]',
} as const;

function declarations(file: string): Map<string, string> {
  const css = fs.readFileSync(path.join(TOKENS, file), "utf8");
  return new Map(
    [...css.matchAll(DECLARATION)].map(([, name, value]) => [
      name,
      value.replace(WHITESPACE, " ").trim(),
    ])
  );
}

const primitives = declarations("primitives.css");
const semantic = declarations("semantic.css");

function themeDeclarations(theme: (typeof THEMES)[number]) {
  const css = fs.readFileSync(path.join(TOKENS, "semantic.css"), "utf8");
  const block = [...css.matchAll(THEME_BLOCK)].find(([, selector]) =>
    selector.includes(THEME_SELECTORS[theme])
  );
  if (!block) {
    throw new Error(`no ${theme} theme block in semantic.css`);
  }
  return new Map(
    [...block[2].matchAll(DECLARATION)].map(([, name, value]) => [
      name,
      value.replace(WHITESPACE, " ").trim(),
    ])
  );
}

const themeTokens = {
  dark: themeDeclarations("dark"),
  light: themeDeclarations("light"),
};

function resolve(value: string): string {
  const reference = VAR_REFERENCE.exec(value);
  if (!reference) {
    return value;
  }
  const next = primitives.get(reference[1]) ?? semantic.get(reference[1]);
  if (next === undefined) {
    throw new Error(`unresolved token ${reference[1]}`);
  }
  return resolve(next);
}

function themeColor(token: string, theme: (typeof THEMES)[number]): string {
  const value = themeTokens[theme].get(token);
  if (value === undefined) {
    throw new Error(`${token} is not set in the ${theme} theme`);
  }
  return resolve(value);
}

function themed(token: string): { dark: string; light: string } {
  const value = semantic.get(token);
  const pair = value ? LIGHT_DARK_PAIR.exec(value) : null;
  if (!pair) {
    throw new Error(`${token} is not a light-dark() pair of tokens`);
  }
  return { dark: resolve(pair[2]), light: resolve(pair[1]) };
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

describe("Notion option color tokens", () => {
  it("define every Notion color except default", () => {
    expect(COLORS).toHaveLength(9);
    for (const color of COLORS) {
      for (const part of ["bg", "fg", "dot"]) {
        expect(semantic.has(`--notion-option-${color}-${part}`)).toBe(true);
      }
    }
  });

  it("take their values from primitives, not raw colors in semantic.css", () => {
    for (const [name, value] of semantic) {
      if (name.startsWith("--notion-option-")) {
        expect(value).not.toMatch(RAW_HEX);
      }
    }
  });

  it("take the dot size from one token in every rule that draws a dot", () => {
    const read = (file: string) =>
      fs.readFileSync(path.join(TOKENS, "components", file), "utf8");
    expect(semantic.get("--notion-option-dot-size")).toMatch(PIXELS);
    expect(read("popup.css")).toMatch(DOT_SIZE_RULE);
    expect(read("popup-controls.css")).toContain(
      "--choice-pill-dot: var(--notion-option-dot-size);"
    );
  });

  it("keeps the option border and dot visible under forced colors", () => {
    const css = fs.readFileSync(
      path.join(TOKENS, "components", "popup.css"),
      "utf8"
    );
    const block = FORCED_COLORS_BLOCK.exec(css)?.[1];
    expect(block).toBeDefined();
    expect(block).toMatch(OPTION_OUTLINE);
    expect(block).toMatch(OPTION_DOT);
  });

  describe.each(COLORS)("%s", (color) => {
    const bg = themed(`--notion-option-${color}-bg`);
    const fg = themed(`--notion-option-${color}-fg`);
    const dot = themed(`--notion-option-${color}-dot`);

    it.each(THEMES)(
      "keeps the label at 4.5:1 or more on its fill in %s",
      (theme) => {
        expect(contrast(bg[theme], fg[theme])).toBeGreaterThanOrEqual(
          MIN_TEXT_CONTRAST
        );
      }
    );

    it.each(THEMES)(
      "keeps the dot at 3:1 or more on its fill in %s",
      (theme) => {
        expect(contrast(bg[theme], dot[theme])).toBeGreaterThanOrEqual(
          MIN_DOT_CONTRAST
        );
      }
    );
  });

  describe("default", () => {
    it.each(THEMES)(
      "keeps the label at 4.5:1 or more on the neutral fill in %s",
      (theme) => {
        expect(
          contrast(
            themeColor("--color-surface-2", theme),
            themeColor("--color-text", theme)
          )
        ).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
      }
    );

    it.each(THEMES)(
      "keeps the dot at 3:1 or more on the neutral fill in %s",
      (theme) => {
        expect(
          contrast(
            themeColor("--color-surface-2", theme),
            themeColor("--color-text-muted", theme)
          )
        ).toBeGreaterThanOrEqual(MIN_DOT_CONTRAST);
      }
    );
  });

  it.each(THEMES)(
    "keeps gray visibly apart from the neutral default fill in %s",
    (theme) => {
      const gray = themed("--notion-option-gray-bg")[theme];
      const neutral = themeColor("--color-surface-2", theme);
      expect(contrast(gray, neutral)).toBeGreaterThanOrEqual(
        MIN_GRAY_SEPARATION
      );
    }
  );
});
