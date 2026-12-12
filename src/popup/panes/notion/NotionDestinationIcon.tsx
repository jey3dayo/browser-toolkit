import type { SyntheticEvent } from "react";
import type { NotionDestinationIcon as DestinationIcon } from "@/schemas/notion";

function hideFailedImage({ currentTarget }: SyntheticEvent<HTMLImageElement>) {
  currentTarget.dataset.failed = "";
}

export function NotionDestinationIcon({
  icon,
}: {
  icon: DestinationIcon | undefined;
}): React.JSX.Element | null {
  if (!icon) {
    return null;
  }
  if (icon.type === "emoji") {
    return (
      <span aria-hidden="true" className="notion-destination-icon">
        {icon.emoji}
      </span>
    );
  }
  const { url } = icon.external;
  return (
    <img
      alt=""
      aria-hidden="true"
      className="notion-destination-icon"
      height={15}
      key={url}
      onError={hideFailedImage}
      referrerPolicy="no-referrer"
      src={url}
      width={15}
    />
  );
}
