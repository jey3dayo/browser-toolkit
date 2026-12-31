import { describe, expect, it } from "vite-plus/test";
import { t as i18nextT } from "@/i18n";
import type { TranslationKey } from "@/i18n/keys";
import { t, tImageZoom } from "@/i18n/lite";
import { resources } from "@/i18n/resources";
import { isRecord } from "@/utils/guards";

function collectLeafKeys(node: unknown, prefix: string): string[] {
  if (!isRecord(node)) {
    return [];
  }
  return Object.entries(node).flatMap(([key, value]) => {
    const dottedKey = `${prefix}${key}`;
    return typeof value === "string"
      ? [dottedKey]
      : collectLeafKeys(value, `${dottedKey}.`);
  });
}

function resolvesToStringLeaf(key: string): boolean {
  let node: unknown = resources.ja.translation;
  for (const segment of key.split(".")) {
    if (!isRecord(node)) {
      return false;
    }
    node = node[segment];
  }
  return typeof node === "string";
}

function assertIsImageZoomKey(
  key: string
): asserts key is Extract<TranslationKey, `imageZoom.${string}`> {
  if (!(key.startsWith("imageZoom.") && resolvesToStringLeaf(key))) {
    throw new Error(`"${key}" does not resolve to a resources string leaf`);
  }
}

const imageZoomKeys = collectLeafKeys(
  resources.ja.translation.imageZoom,
  "imageZoom."
);

describe("i18n lite resolver", () => {
  it.each(["imageZoom.missingKey", "imageZoom.errors"])(
    "preserves %s when it cannot resolve a translation string",
    (key) => {
      expect(Reflect.apply(t, undefined, [key])).toBe(key);
    }
  );

  it("walked at least one imageZoom leaf key", () => {
    expect(imageZoomKeys.length).toBeGreaterThan(0);
  });

  it("returns the same strings as the i18next-backed t for every imageZoom leaf", () => {
    for (const key of imageZoomKeys) {
      assertIsImageZoomKey(key);
      expect(tImageZoom(key)).toBe(i18nextT(key));
    }
  });

  it("has no interpolation placeholders in imageZoom strings", () => {
    for (const key of imageZoomKeys) {
      assertIsImageZoomKey(key);
      expect(tImageZoom(key)).not.toContain("{{");
    }
  });
});
