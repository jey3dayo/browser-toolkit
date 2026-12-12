import { useEffect, useRef, useState } from "react";
import { is } from "valibot";
import {
  NotionExternalFileUrlSchema,
  type NotionResolvedDestination,
} from "@/schemas/notion";

const IMAGE_TIMEOUT_MS = 1000;

function preloadImage(url: string, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    const finish = (loaded: boolean) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", fail);
      image.onload = null;
      image.onerror = null;
      if (!loaded) {
        image.removeAttribute("src");
      }
      resolve(loaded);
    };
    const fail = () => finish(false);
    const timeout = setTimeout(fail, IMAGE_TIMEOUT_MS);
    signal.addEventListener("abort", fail, { once: true });
    image.setAttribute("referrerpolicy", "no-referrer");
    image.onload = () => finish(true);
    image.onerror = fail;
    image.src = url;
  });
}

export function useNotionDestinationImages(
  destinations: readonly NotionResolvedDestination[],
  selectedId: string | undefined,
  lookupAttempt: number
): ReadonlySet<string> {
  const successful = useRef(new Set<string>());
  const batch = useRef<{ controller: AbortController; key: string } | null>(
    null
  );
  const [ready, setReady] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(
    () => () => {
      batch.current?.controller.abort();
      batch.current = null;
    },
    []
  );

  useEffect(() => {
    const urls = new Set<string>();
    for (const { icon } of destinations) {
      if (
        icon?.type === "external" &&
        is(NotionExternalFileUrlSchema, icon.external.url)
      ) {
        urls.add(icon.external.url);
      }
    }
    const key = JSON.stringify([selectedId, lookupAttempt, [...urls].sort()]);
    if (batch.current?.key === key) {
      return;
    }
    batch.current?.controller.abort();
    const controller = new AbortController();
    batch.current = { controller, key };
    const { signal } = controller;
    const pending = [...urls].filter((url) => !successful.current.has(url));
    if (pending.length === 0) {
      return;
    }
    Promise.all(
      pending.map(async (url) =>
        (await preloadImage(url, signal)) ? [url] : []
      )
    ).then((results) => {
      const loaded = results.flat();
      if (!signal.aborted && loaded.length > 0) {
        const next = new Set([...successful.current, ...loaded]);
        successful.current = next;
        setReady(next);
      }
    });
  }, [destinations, lookupAttempt, selectedId]);

  return ready;
}

export function withReadyDestinationIcon(
  option: NotionResolvedDestination,
  ready: ReadonlySet<string>
): NotionResolvedDestination {
  return option.icon?.type === "external" &&
    !ready.has(option.icon.external.url)
    ? { ...option, icon: undefined }
    : option;
}
