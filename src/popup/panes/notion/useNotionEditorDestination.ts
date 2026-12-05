import { useCallback, useMemo, useState } from "react";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import { sameDestination } from "@/popup/panes/notion/useNotionFormSchema";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseDestination,
  NotionDatabaseOption,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

export function useNotionEditorDestination(
  runtime: PopupRuntime,
  selection: NotionDatabaseDestination | null,
  savedToken: string | null,
  knownDestination?: NotionDatabaseOption
) {
  const [refreshRequested, setRefreshRequested] = useState(false);
  const [chosen, setChosen] = useState<NotionDatabaseOption | null>(null);
  const displayed = refreshRequested
    ? undefined
    : [chosen, knownDestination].find(
        (known) => known && sameDestination(known, selection)
      );
  const pairs = useMemo(
    () => (selection && !displayed ? [selection] : null),
    [displayed, selection]
  );
  const { loading, options, refresh } = useNotionDestinations(
    runtime,
    pairs,
    savedToken,
    true
  );
  const resolvedDestination =
    displayed ?? (selection && options?.get(notionDestinationId(selection)));
  const refreshName = useCallback(() => {
    setRefreshRequested(true);
    refresh();
  }, [refresh]);
  const keepChosenName = useCallback((option: NotionDatabaseOption) => {
    setChosen(option);
    setRefreshRequested(false);
  }, []);

  return {
    currentDestination:
      resolvedDestination ?? (selection && { ...selection, label: "" }),
    keepChosenName,
    refreshName,
    resolvedDestination,
    resolving: loading,
  };
}
