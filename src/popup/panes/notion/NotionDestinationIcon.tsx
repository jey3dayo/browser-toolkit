import { useCallback } from "react";
import type { NotionDestinationIcon as DestinationIcon } from "@/schemas/notion";

export function NotionDestinationIcon({
  icon,
  image,
}: {
  icon: DestinationIcon | undefined;
  image?: HTMLImageElement;
}): React.JSX.Element | null {
  const mountImage = useCallback(
    (host: HTMLSpanElement | null) => {
      if (host && image) {
        host.append(image);
        return () => image.remove();
      }
    },
    [image]
  );
  if (icon?.type === "emoji") {
    return (
      <span aria-hidden="true" className="notion-destination-icon">
        {icon.emoji}
      </span>
    );
  }
  return image ? (
    <span
      aria-hidden="true"
      className="notion-destination-icon"
      ref={mountImage}
    />
  ) : null;
}
