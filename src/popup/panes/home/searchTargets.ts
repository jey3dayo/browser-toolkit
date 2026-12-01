import {
  DEFAULT_SEARCH_ENGINE_GROUPS,
  normalizeSearchEngineGroups,
  resolveGroupSearchEngines,
  type SearchEngineGroup,
} from "@/search_engine_groups";
import type { SearchEngine } from "@/search_engine_types";
import {
  DEFAULT_SEARCH_ENGINES,
  normalizeSearchEngines,
} from "@/search_engines";

export type SearchGroupTarget = {
  group: SearchEngineGroup;
  engines: SearchEngine[];
};

export type SearchTargets = {
  engines: SearchEngine[];
  groups: SearchGroupTarget[];
};

export const EMPTY_SEARCH_TARGETS: SearchTargets = { engines: [], groups: [] };

function orDefaults<T>(items: T[], defaults: T[]): T[] {
  return items.length > 0 ? items : defaults;
}

export function resolveSearchTargets(
  storedEngines: unknown,
  storedGroups: unknown
): SearchTargets {
  const engines = orDefaults(
    normalizeSearchEngines(storedEngines),
    DEFAULT_SEARCH_ENGINES
  );
  const groups = orDefaults(
    normalizeSearchEngineGroups(storedGroups),
    DEFAULT_SEARCH_ENGINE_GROUPS
  );
  return {
    engines: engines.filter((engine) => engine.enabled),
    groups: groups
      .filter((group) => group.enabled)
      .map((group) => ({
        engines: resolveGroupSearchEngines(group, engines),
        group,
      }))
      .filter((target) => target.engines.length > 0),
  };
}
