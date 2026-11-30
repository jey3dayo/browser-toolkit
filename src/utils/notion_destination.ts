export function normalizeNotionDestinationText(text: string): string {
  return text.replace(/[ \t\r\n]+/gu, " ").replace(/^ | $/gu, "");
}

export function notionDestinationDetails(
  label: string,
  sourceName: string | undefined,
  parentLabel: string | undefined
): string {
  const parentSuffix = `（${parentLabel}）`;
  const hasParentSuffix = Boolean(parentLabel) && label.endsWith(parentSuffix);
  const mainLabel = hasParentSuffix
    ? label.slice(0, -parentSuffix.length)
    : label;
  const visibleLabel = normalizeNotionDestinationText(label);
  const visibleMainLabel = normalizeNotionDestinationText(mainLabel);
  const visibleParent = normalizeNotionDestinationText(parentLabel ?? "");
  const isRepresented = (name: string) => {
    const visibleName = normalizeNotionDestinationText(name);
    return (
      visibleName === visibleLabel ||
      visibleName === visibleMainLabel ||
      visibleMainLabel.endsWith(` / ${visibleName}`) ||
      (hasParentSuffix && visibleName === visibleParent)
    );
  };
  return [sourceName, parentLabel]
    .filter((name): name is string => Boolean(name && !isRepresented(name)))
    .join(" · ");
}

export function notionDestinationKey(label: string, details: string): string {
  return JSON.stringify([
    normalizeNotionDestinationText(label),
    normalizeNotionDestinationText(details),
  ]);
}
