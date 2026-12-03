const CONTROL =
  'button, input:not([aria-hidden="true"]):not([type="hidden"]), textarea';
const REGION = "[data-field-editor], [data-field-panel]";

function unavailable(element: HTMLElement): boolean {
  return (
    element.matches(":disabled") ||
    element.getAttribute("aria-disabled") === "true"
  );
}

function rowToggle(root: HTMLElement, key: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>("[data-field-toggle]")].find(
    (element) => element.dataset.fieldToggle === key
  );
}

export function focusRowEditor(root: HTMLElement, key: string): void {
  const first = [...root.querySelectorAll<HTMLElement>(REGION)]
    .filter(
      (region) =>
        (region.dataset.fieldEditor ?? region.dataset.fieldPanel) === key
    )
    .map((region) => region.querySelector<HTMLElement>(CONTROL))
    .find((control) => control !== null);
  const target = first && !unavailable(first) ? first : rowToggle(root, key);
  target?.focus();
}
