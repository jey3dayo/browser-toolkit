import { useCallback, useState } from "react";
import type { NotionDestinationIcon as DestinationIcon } from "@/schemas/notion";

const ICON_IMAGE_SIZE = 15;

type ImageState = "failed" | "loaded" | "loading";

function ExternalDestinationIcon({ url }: { url: string }): React.JSX.Element {
  const [state, setState] = useState<ImageState>("loading");
  const watchImage = useCallback((node: HTMLImageElement | null) => {
    if (!node) {
      return;
    }
    const markLoaded = () => setState("loaded");
    const markFailed = () => setState("failed");
    if (node.complete && node.currentSrc) {
      setState(
        node.naturalWidth > 0 || node.naturalHeight > 0 ? "loaded" : "failed"
      );
    }
    node.addEventListener("error", markFailed, { once: true });
    node.addEventListener("load", markLoaded, { once: true });
    return () => {
      node.removeEventListener("error", markFailed);
      node.removeEventListener("load", markLoaded);
    };
  }, []);
  return (
    <span
      aria-hidden="true"
      className="notion-destination-icon"
      data-kind="image"
      data-state={state}
    >
      {state === "failed" ? null : (
        <img
          alt=""
          decoding="async"
          height={ICON_IMAGE_SIZE}
          loading="lazy"
          ref={watchImage}
          referrerPolicy="no-referrer"
          src={url}
          width={ICON_IMAGE_SIZE}
        />
      )}
    </span>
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
  if (icon.type === "external") {
    return <ExternalDestinationIcon key={icon.url} url={icon.url} />;
  }
  return (
    <span aria-hidden="true" className="notion-destination-icon">
      {icon.emoji}
    </span>
  );
}
