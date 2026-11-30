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
  const isRepresented = (name: string) =>
    name === label ||
    name === mainLabel ||
    mainLabel.endsWith(` / ${name}`) ||
    (hasParentSuffix && name === parentLabel);
  return [sourceName, parentLabel]
    .filter((name): name is string => Boolean(name && !isRepresented(name)))
    .join(" · ");
}

export function notionDestinationKey(label: string, details: string): string {
  return JSON.stringify([label, details]);
}
