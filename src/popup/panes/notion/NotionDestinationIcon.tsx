import { useCallback, useState } from "react";
import { is } from "valibot";
import {
  type NotionDestinationIcon as DestinationIcon,
  NotionExternalFileUrlSchema,
} from "@/schemas/notion";

function DestinationImage({ url }: { url: string }): React.JSX.Element | null {
  const [failed, setFailed] = useState(false);
  const hideImage = useCallback(() => setFailed(true), []);
  return failed ? null : (
    <img
      alt=""
      aria-hidden="true"
      className="notion-destination-icon"
      height={15}
      onError={hideImage}
      referrerPolicy="no-referrer"
      src={url}
      width={15}
    />
  );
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
  return is(NotionExternalFileUrlSchema, url) ? (
    <DestinationImage key={url} url={url} />
  ) : null;
}
