import { Result } from "@praha/byethrow";
import { useEffect, useState } from "react";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import {
  NOTION_DESTINATION_QUERY_MAX_LENGTH,
  type NotionDatabaseOption,
} from "@/schemas/notion";
import {
  normalizeNotionDestinationText,
  notionDestinationId,
} from "@/utils/notion_destination";

export const DESTINATION_QUERY_DEBOUNCE_MS = 300;

type QueryOutcome = {
  incomplete: boolean;
  options: NotionDatabaseOption[];
  settled: boolean;
};

type QueryResult = QueryOutcome & {
  attempt: number;
  query: string;
  runtime: PopupRuntime;
  savedToken: string;
};

type DestinationQuerySearch = {
  incomplete: boolean;
  options: NotionDatabaseOption[];
  searching: boolean;
};

function serverSearchQuery(input: string): string | undefined {
  const query = normalizeNotionDestinationText(input);
  return query && query.length <= NOTION_DESTINATION_QUERY_MAX_LENGTH
    ? query
    : undefined;
}

export function mergeDestinationOptions(
  listed: readonly NotionDatabaseOption[],
  searched: readonly NotionDatabaseOption[]
): NotionDatabaseOption[] {
  const searchedById = new Map(
    searched.map((option) => [notionDestinationId(option), option])
  );
  const listedIds = new Set(listed.map(notionDestinationId));
  return [
    ...listed.map(
      (option) => searchedById.get(notionDestinationId(option)) ?? option
    ),
    ...searched.filter((option) => !listedIds.has(notionDestinationId(option))),
  ];
}

async function searchDestinations(
  runtime: PopupRuntime,
  query: string,
  isCurrent: () => boolean,
  publish: (outcome: QueryOutcome) => void
): Promise<void> {
  const first = await sendNotionRequest(runtime, {
    action: "notionListDatabases",
    query,
  });
  if (Result.isFailure(first)) {
    publish({ incomplete: true, options: [], settled: true });
    return;
  }
  const { incomplete, options, resolving } = first.value;
  if (!resolving) {
    publish({ incomplete, options, settled: true });
    return;
  }
  publish({ incomplete, options, settled: false });
  if (!isCurrent()) {
    return;
  }
  const settled = await sendNotionRequest(runtime, {
    action: "notionListDatabases",
    query,
    settle: true,
  });
  publish(
    Result.isFailure(settled)
      ? { incomplete: true, options, settled: true }
      : {
          incomplete: settled.value.incomplete,
          options: settled.value.options,
          settled: true,
        }
  );
}

export function useDestinationQuerySearch(
  runtime: PopupRuntime,
  savedToken: string | null,
  attempt: number,
  input: string
): DestinationQuerySearch {
  const query = serverSearchQuery(input);
  const [result, setResult] = useState<QueryResult | null>(null);

  useEffect(() => {
    if (!savedToken || query === undefined) {
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      searchDestinations(
        runtime,
        query,
        () => active,
        (outcome) => {
          if (active) {
            setResult({ ...outcome, attempt, query, runtime, savedToken });
          }
        }
      );
    }, DESTINATION_QUERY_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt, query, runtime, savedToken]);

  if (!savedToken || query === undefined) {
    return { incomplete: false, options: [], searching: false };
  }
  const current =
    result?.attempt === attempt &&
    result.runtime === runtime &&
    result.savedToken === savedToken
      ? result
      : null;
  const answered = current?.query === query && current.settled;
  return {
    incomplete: answered && current.incomplete,
    options: current?.options ?? [],
    searching: !answered,
  };
}
