import { Result } from "@praha/byethrow";
import { useEffect, useState } from "react";
import {
  EMPTY_SEARCH_TARGETS,
  resolveSearchTargets,
  type SearchTargets,
} from "@/popup/panes/home/searchTargets";
import type { PopupRuntime } from "@/popup/runtime";

export function useSearchTargets(
  runtime: Pick<PopupRuntime, "storageSyncGet">
): SearchTargets {
  const [targets, setTargets] = useState<SearchTargets>(EMPTY_SEARCH_TARGETS);

  useEffect(() => {
    let cancelled = false;
    const load = async (): Promise<void> => {
      const stored = await runtime.storageSyncGet([
        "searchEngineGroups",
        "searchEngines",
      ]);
      if (cancelled) {
        return;
      }
      setTargets(
        Result.isSuccess(stored)
          ? resolveSearchTargets(
              stored.value.searchEngines,
              stored.value.searchEngineGroups
            )
          : resolveSearchTargets(undefined, undefined)
      );
    };
    load().catch(() => {
      if (!cancelled) {
        setTargets(resolveSearchTargets(undefined, undefined));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [runtime]);

  return targets;
}
