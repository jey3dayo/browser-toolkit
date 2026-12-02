import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseDestination,
  NotionError,
  NotionResolvedDestination,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

export function useNotionDestinations(
  runtime: PopupRuntime,
  destinations: readonly NotionDatabaseDestination[] | null,
  connection: string | boolean | null
) {
  const [attempt, setAttempt] = useState(0);
  const answeredAttempt = useRef(0);
  const [loaded, setLoaded] = useState<{
    attempt: number;
    connection: typeof connection;
    destinations: typeof destinations;
    error?: NotionError;
    options: ReadonlyMap<string, NotionResolvedDestination>;
    runtime: PopupRuntime;
  } | null>(null);
  const refresh = useCallback(() => setAttempt((previous) => previous + 1), []);

  useEffect(() => {
    if (!(connection && destinations?.length)) {
      return;
    }
    let active = true;
    const pairs = new Map(
      destinations.map(({ databaseId, dataSourceId }) => {
        const pair = { databaseId, dataSourceId };
        return [notionDestinationId(pair), pair];
      })
    );
    sendNotionRequest(runtime, {
      action: "notionResolveDestinations",
      destinations: [...pairs.values()],
      ...(answeredAttempt.current !== attempt && { refresh: true }),
    }).then((result) => {
      if (active) {
        answeredAttempt.current = attempt;
        const options = Result.isSuccess(result)
          ? result.value.filter(
              (option) => option.label && pairs.has(notionDestinationId(option))
            )
          : [];
        setLoaded({
          attempt,
          connection,
          destinations,
          error: Result.isFailure(result) ? result.error : undefined,
          options: new Map(
            options.map((option) => [notionDestinationId(option), option])
          ),
          runtime,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [attempt, connection, destinations, runtime]);

  const current =
    loaded &&
    loaded.destinations === destinations &&
    loaded.connection === connection &&
    loaded.attempt === attempt &&
    loaded.runtime === runtime;
  return {
    error: current ? loaded.error : undefined,
    loading: Boolean(connection && destinations?.length && !current),
    options: current ? loaded.options : undefined,
    refresh,
  };
}
