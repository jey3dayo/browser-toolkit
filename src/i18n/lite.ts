import type { TranslationKey } from "@/i18n/keys";
import { resources } from "@/i18n/resources";
import { imageZoom } from "@/i18n/resources/page-tools";
import { isRecord } from "@/utils/guards";

function resolve(root: unknown, key: string): string | undefined {
  let node = root;
  for (const segment of key.split(".")) {
    if (!isRecord(node)) {
      return;
    }
    node = node[segment];
  }
  return typeof node === "string" ? node : undefined;
}

export function t(key: TranslationKey): string {
  return resolve(resources.ja.translation, key) ?? key;
}

const viewerMessages = { imageZoom };

export function tImageZoom(
  key: Extract<TranslationKey, `imageZoom.${string}`>
): string {
  return resolve(viewerMessages, key) ?? key;
}
