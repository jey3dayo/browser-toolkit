import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { is } from "valibot";
import type { ClipView } from "@/popup/panes/notion/notionClipState";
import {
  type NotionDestinationIcon,
  NotionExternalFileUrlSchema,
  type NotionForm,
  type NotionResolvedDestination,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

const IMAGE_TIMEOUT_MS = 1000;
type IconChoices = ReadonlyMap<string, NotionDestinationIcon | undefined>;

function preloadImage(
  url: string,
  signal: AbortSignal,
  timeLeft: number
): Promise<boolean> {
  if (timeLeft <= 0) {
    return Promise.resolve(false);
  }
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
    const timeout = setTimeout(fail, timeLeft);
    signal.addEventListener("abort", fail, { once: true });
    image.setAttribute("referrerpolicy", "no-referrer");
    image.onload = () => finish(true);
    image.onerror = fail;
    image.src = url;
  });
}

function externalUrl(
  icon: NotionDestinationIcon | undefined
): string | undefined {
  return icon?.type === "external" &&
    is(NotionExternalFileUrlSchema, icon.external.url)
    ? icon.external.url
    : undefined;
}

function chooseIcons(
  destinations: ReadonlyMap<string, NotionResolvedDestination>,
  published: IconChoices,
  results: ReadonlyMap<string, boolean>
) {
  const ready = new Map(published);
  const pending = new Set<string>();
  for (const [id, { icon }] of destinations) {
    if (ready.has(id)) {
      continue;
    }
    const url = externalUrl(icon);
    if (url && !results.has(url)) {
      pending.add(url);
    } else {
      ready.set(
        id,
        icon?.type === "emoji" || (url && results.get(url)) ? icon : undefined
      );
    }
  }
  return { pending, ready };
}

function useDestinationImages(
  destinations: ReadonlyMap<string, NotionResolvedDestination>,
  published: IconChoices,
  active: boolean,
  presented: boolean
) {
  const requests = useRef(new Map<string, AbortController>());
  const initialDeadline = useRef<number | undefined>(undefined);
  const [results, setResults] = useState<ReadonlyMap<string, boolean>>(
    () => new Map()
  );
  const { ready, pending } = useMemo(
    () => chooseIcons(destinations, published, results),
    [destinations, published, results]
  );

  useEffect(() => {
    if (!active && results.size > 0) {
      setResults(new Map());
    }
    if (!active || presented) {
      initialDeadline.current = undefined;
    } else if (pending.size > 0) {
      initialDeadline.current ??= performance.now() + IMAGE_TIMEOUT_MS;
    }
    for (const [url, controller] of requests.current) {
      if (!pending.has(url)) {
        controller.abort();
        requests.current.delete(url);
      }
    }
    for (const url of pending) {
      if (requests.current.has(url)) {
        continue;
      }
      const controller = new AbortController();
      requests.current.set(url, controller);
      const { signal } = controller;
      const now = performance.now();
      const deadline = initialDeadline.current ?? now + IMAGE_TIMEOUT_MS;
      preloadImage(url, signal, deadline - now).then((loaded) => {
        if (!signal.aborted) {
          setResults((previous) => new Map(previous).set(url, loaded));
        }
      });
    }
  }, [active, pending, presented, results]);

  useEffect(() => {
    const activeRequests = requests.current;
    return () => {
      for (const controller of activeRequests.values()) {
        controller.abort();
      }
      activeRequests.clear();
    };
  }, []);

  return { pending: pending.size > 0, ready };
}

export function usePreparedNotionDestinations({
  baseOptions,
  chips,
  destination,
  destinationId,
  destinationLoading,
  initialForm,
  options,
  screen,
}: {
  baseOptions: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  chips: readonly NotionForm[];
  destination: NotionResolvedDestination | undefined;
  destinationId: string | undefined;
  destinationLoading: boolean;
  initialForm: boolean;
  options: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  screen: ClipView["screen"];
}) {
  const active = screen !== "list" && screen !== "saved";
  const [published, setPublished] = useState<IconChoices>(() => new Map());
  const [presented, setPresented] = useState(false);
  const sources = useMemo(() => {
    const candidates = new Map<string, NotionResolvedDestination>();
    if (active) {
      for (const chip of chips) {
        const id = notionDestinationId(chip);
        const option = (options ?? baseOptions)?.get(id);
        if (option) {
          candidates.set(id, option);
        }
      }
      if (destination) {
        candidates.set(notionDestinationId(destination), destination);
      }
    }
    return candidates;
  }, [active, baseOptions, chips, destination, options]);
  const { pending, ready } = useDestinationImages(
    sources,
    published,
    active,
    presented
  );
  const preparing =
    active && !presented && (pending || (!destination && destinationLoading));

  useLayoutEffect(() => {
    if (!active) {
      setPresented(false);
      if (published.size > 0) {
        setPublished(new Map());
      }
    } else if (!preparing) {
      setPresented(true);
      const decisions =
        destinationId && !ready.has(destinationId)
          ? new Map(ready).set(destinationId, undefined)
          : ready;
      if (decisions.size !== published.size) {
        setPublished(decisions);
      }
    }
  }, [active, destinationId, preparing, published, ready]);

  const displayOptions = useMemo(
    () =>
      options &&
      new Map(
        [...options].flatMap(([id, option]) =>
          ready.has(id) ? [[id, { ...option, icon: ready.get(id) }]] : []
        )
      ),
    [options, ready]
  );
  return {
    destination: destination && {
      ...destination,
      icon: ready.get(notionDestinationId(destination)),
    },
    options: displayOptions,
    preparing: preparing || (screen === "list" && initialForm),
  };
}
