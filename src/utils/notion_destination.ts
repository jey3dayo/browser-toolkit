export function notionDestinationDetails(
  label: string,
  sourceName: string | undefined,
  parentLabel: string | undefined
): string {
  const isRepresented = (name: string) =>
    name === label ||
    label.endsWith(` / ${name}`) ||
    label.endsWith(`（${name}）`);
  return [sourceName, parentLabel]
    .filter((name): name is string => Boolean(name && !isRepresented(name)))
    .join(" · ");
}

export function notionDestinationKey(label: string, details: string): string {
  return JSON.stringify([label, details]);
}
