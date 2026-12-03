import { Result } from "@praha/byethrow";
import { useEffect, useMemo, useState } from "react";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionForm, NotionResolvedDestination } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

const NO_FORMS: readonly NotionForm[] = [];

function useSeparatelyResolvedDestinations(
  runtime: PopupRuntime,
  forms: readonly NotionForm[],
  connection: string | null
) {
  const [loaded, setLoaded] = useState<{
    connection: typeof connection;
    forms: typeof forms;
    options: ReadonlyMap<string, NotionResolvedDestination>;
    runtime: PopupRuntime;
  } | null>(null);
  useEffect(() => {
    if (!connection || forms.length === 0) {
      return;
    }
    let active = true;
    const pairs = new Map(
      forms.map(({ databaseId, dataSourceId }) => {
        const pair = { databaseId, dataSourceId };
        return [notionDestinationId(pair), pair];
      })
    );
    Promise.all(
      [...pairs].map(async ([id, pair]) => {
        const result = await sendNotionRequest(runtime, {
          action: "notionResolveDestinations",
          destinations: [pair],
        });
        const option = Result.isSuccess(result)
          ? result.value.find(
              (candidate) =>
                candidate.label && notionDestinationId(candidate) === id
            )
          : undefined;
        return option ? ([id, option] as const) : undefined;
      })
    ).then((entries) => {
      if (active) {
        setLoaded({
          connection,
          forms,
          options: new Map(entries.filter((entry) => entry !== undefined)),
          runtime,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [connection, forms, runtime]);
  const current =
    loaded?.forms === forms &&
    loaded.connection === connection &&
    loaded.runtime === runtime;
  return {
    loading: Boolean(connection && forms.length > 0 && !current),
    options: current ? loaded.options : undefined,
  };
}

export function useNotionClipDestinations(
  runtime: PopupRuntime,
  resolved: readonly NotionForm[] | null,
  extraForms: readonly NotionForm[],
  connection: string | null
) {
  const main = useNotionDestinations(runtime, resolved, connection);
  const unresolved = useMemo(
    () =>
      main.options && !main.error
        ? extraForms.filter(
            (form) => !main.options?.has(notionDestinationId(form))
          )
        : NO_FORMS,
    [extraForms, main.error, main.options]
  );
  const extra = useSeparatelyResolvedDestinations(
    runtime,
    unresolved,
    connection
  );
  const options = useMemo(
    () =>
      main.options && extra.options?.size
        ? new Map([...extra.options, ...main.options])
        : main.options,
    [extra.options, main.options]
  );
  return { destinations: { ...main, options }, extraLoading: extra.loading };
}
