import type { NotionDestinationIcon as DestinationIcon } from "@/schemas/notion";

export function NotionDestinationIcon({
  icon,
}: {
  icon: DestinationIcon | undefined;
}): React.JSX.Element | null {
  return icon ? (
    <span aria-hidden="true" className="notion-destination-icon">
      {icon.emoji}
    </span>
  ) : null;
}
