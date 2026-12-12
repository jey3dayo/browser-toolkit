import { useCallback, useEffect, useRef, useState } from "react";
import { is } from "valibot";
import {
  type NotionDestinationIcon,
  NotionExternalFileUrlSchema,
} from "@/schemas/notion";

const IMAGE_TIMEOUT_MS = 1000;
type DestinationImage = HTMLImageElement | undefined;

function loadImage(url: string): Promise<DestinationImage> {
  return new Promise((resolve) => {
    const image = new Image(15, 15);
    const finish = (loaded?: HTMLImageElement) => {
      clearTimeout(timeout);
      image.onload = null;
      image.onerror = null;
      if (!loaded) {
        image.removeAttribute("src");
      }
      resolve(loaded);
    };
    const timeout = setTimeout(finish, IMAGE_TIMEOUT_MS);
    image.alt = "";
    image.setAttribute("referrerpolicy", "no-referrer");
    image.onload = () => finish(image);
    image.onerror = () => finish();
    image.src = url;
  });
}

export function destinationImageUrl(
  icon: NotionDestinationIcon | undefined
): string | undefined {
  return icon?.type === "external" &&
    is(NotionExternalFileUrlSchema, icon.external.url)
    ? icon.external.url
    : undefined;
}

function imageKey(id: string, url: string): string {
  return JSON.stringify([id, url]);
}

export function useNotionDestinationImages(
  sources: ReadonlyMap<string, string>
) {
  const requests = useRef(new Map<string, Promise<DestinationImage>>());
  const failed = useRef(new Set<string>());
  const [settled, setSettled] = useState<ReadonlyMap<string, DestinationImage>>(
    () => new Map()
  );
  const pending = [...sources].some(
    ([id, url]) => !settled.has(imageKey(id, url))
  );
  useEffect(() => {
    if (!pending) {
      return;
    }
    let active = true;
    Promise.all(
      [...sources].map(async ([id, url]) => {
        const key = imageKey(id, url);
        const request =
          requests.current.get(key) ??
          (failed.current.has(url)
            ? Promise.resolve(undefined)
            : loadImage(url));
        requests.current.set(key, request);
        const image = await request;
        if (!image) {
          failed.current.add(url);
        }
        return { image, key };
      })
    ).then((images) => {
      if (active) {
        setSettled((previous) => {
          const next = new Map(previous);
          for (const { image, key } of images) {
            next.set(key, image);
          }
          return next;
        });
      }
    });
    return () => {
      active = false;
    };
  }, [pending, sources]);
  const imageFor = useCallback(
    (id: string) => {
      const url = sources.get(id);
      return url ? settled.get(imageKey(id, url)) : undefined;
    },
    [settled, sources]
  );
  return { imageFor, pending };
}
