import { Result } from "@praha/byethrow";
import { useEffect, useMemo, useState } from "react";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionForm, NotionResolvedDestination } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

const NO_FORMS: readonly NotionForm[] = [];

type Answers = {
  answered: ReadonlySet<string>;
  connection: string | null;
  forms: readonly NotionForm[];
  options: ReadonlyMap<string, NotionResolvedDestination>;
  runtime: PopupRuntime;
};

function useSeparatelyResolvedDestinations(
  runtime: PopupRuntime,
  forms: readonly NotionForm[],
  connection: string | null
) {
  const [loaded, setLoaded] = useState<Answers | null>(null);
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
    for (const [id, pair] of pairs) {
      sendNotionRequest(runtime, {
        action: "notionResolveDestinations",
        destinations: [pair],
      }).then((result) => {
        if (!active) {
          return;
        }
        const option = Result.isSuccess(result)
          ? result.value.find(
              (candidate) =>
                candidate.label && notionDestinationId(candidate) === id
            )
          : undefined;
        setLoaded((previous) => {
          const base =
            previous?.forms === forms &&
            previous.connection === connection &&
            previous.runtime === runtime
              ? previous
              : undefined;
          return {
            answered: new Set([...(base?.answered ?? []), id]),
            connection,
            forms,
            options: new Map([
              ...(base?.options ?? []),
              ...(option ? [[id, option] as const] : []),
            ]),
            runtime,
          };
        });
      });
    }
    return () => {
      active = false;
    };
  }, [connection, forms, runtime]);
  const current =
    loaded?.forms === forms &&
    loaded.connection === connection &&
    loaded.runtime === runtime
      ? loaded
      : undefined;
  const pending = useMemo(
    () =>
      new Set(
        connection
          ? forms
              .map(notionDestinationId)
              .filter((id) => !current?.answered.has(id))
          : []
      ),
    [connection, current, forms]
  );
  return { options: current?.options, pending };
}

export function useNotionClipDestinations(
  runtime: PopupRuntime,
  {
    candidates,
    connection,
    extraForms,
    head,
    resolved,
  }: {
    candidates: readonly NotionForm[];
    connection: string | null;
    extraForms: readonly NotionForm[];
    head: NotionForm | undefined;
    resolved: readonly NotionForm[] | null;
  }
) {
  const bundled = useNotionDestinations(runtime, resolved, connection);
  const headOnly = useMemo(
    () => (bundled.error && head ? [head] : NO_FORMS),
    [bundled.error, head]
  );
  const fallback = useSeparatelyResolvedDestinations(
    runtime,
    headOnly,
    connection
  );
  const fallbackAnswered =
    fallback.options !== undefined && fallback.pending.size === 0;
  const recovered = Boolean(fallback.options?.size) && fallbackAnswered;
  const main = useMemo(
    () => ({
      ...bundled,
      error:
        bundled.error && fallbackAnswered && !recovered
          ? bundled.error
          : undefined,
      loading: bundled.loading || (headOnly.length > 0 && !fallbackAnswered),
      options: recovered ? fallback.options : bundled.options,
    }),
    [bundled, fallback.options, fallbackAnswered, headOnly, recovered]
  );
  const unresolved = useMemo(
    () =>
      main.options && !main.error && !main.loading
        ? extraForms.filter(
            (form) => !main.options?.has(notionDestinationId(form))
          )
        : NO_FORMS,
    [extraForms, main.error, main.loading, main.options]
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
  const candidatesPending = candidates.some((form) =>
    extra.pending.has(notionDestinationId(form))
  );
  return { candidatesPending, destinations: { ...main, options } };
}
