import { SELECTED_TEXT_CACHE_TIMEOUT_MS } from "@/constants/timeouts";

const selections = new WeakMap<
  Document,
  { text: string; url: string; selectedAt: number }
>();

export function cacheCurrentSelection(): void {
  const text = window.getSelection()?.toString().trim();
  if (text) {
    selections.set(document, {
      selectedAt: Date.now(),
      text,
      url: window.location.href,
    });
  }
}

export function getCachedSelection(): string | null {
  const selection = selections.get(document);
  if (!selection) {
    return null;
  }
  const age = Date.now() - selection.selectedAt;
  if (
    selection.url !== window.location.href ||
    age < 0 ||
    age > SELECTED_TEXT_CACHE_TIMEOUT_MS
  ) {
    selections.delete(document);
    return null;
  }
  return selection.text;
}

export function setupSelectionCache(): void {
  const cachedDocument = document;
  const clearSelection = (): void => {
    selections.delete(cachedDocument);
  };
  window.addEventListener("pagehide", clearSelection);
  window.navigation?.addEventListener("currententrychange", clearSelection);
  cachedDocument.addEventListener("mouseup", (event) => {
    if (event.isTrusted) {
      cacheCurrentSelection();
    }
  });
}
