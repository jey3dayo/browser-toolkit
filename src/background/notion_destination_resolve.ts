import { Result } from "@praha/byethrow";
import type { NotionDatabaseOption, NotionError } from "@/schemas/notion";
import type { RecordDiscoveryDiagnostic } from "./notion_destination_diagnostics";
import {
  type DiscoveryReport,
  describeNotionDatabase,
  fetchContainingPageTitle,
  fetchNotionDatabase,
  type NotionApiParent,
  type NotionDatabaseInfo,
  type ParentPageTitles,
  type RawNotionSource,
  type RequestOrigin,
  recordUnresolvedParent,
} from "./notion_destination_fetch";
import {
  collidingOptions,
  composeDestinationLabels,
  firstConnectionFailure,
  omitAmbiguousDestinations,
} from "./notion_destination_labels";
import type { NotionResult } from "./notion_http";

export type NotionDatabaseSearch = {
  hasMore?: true;
  failure?: NotionError;
  incomplete: boolean;
  options: NotionDatabaseOption[];
};

export function standaloneOptions(
  sources: readonly RawNotionSource[]
): Map<string, NotionDatabaseOption> {
  const sourceCounts = new Map<string, number>();
  for (const { databaseId } of sources) {
    sourceCounts.set(databaseId, (sourceCounts.get(databaseId) ?? 0) + 1);
  }
  const options = new Map<string, NotionDatabaseOption>();
  for (const { databaseId, dataSourceId, icon, ownTitle } of sources) {
    if (ownTitle && sourceCounts.get(databaseId) === 1) {
      options.set(dataSourceId, {
        databaseId,
        dataSourceId,
        ...(icon && { icon }),
        label: ownTitle,
      });
    }
  }
  return options;
}

export type FetchedNotionDatabase = {
  info: NotionDatabaseInfo;
  parent: NotionApiParent;
};

async function fetchNotionDatabaseDetail(
  token: string,
  databaseId: string,
  { priority, record, reportFailure, signal }: DiscoveryReport
): Promise<FetchedNotionDatabase | undefined> {
  const database = await fetchNotionDatabase(
    token,
    databaseId,
    { priority, signal },
    record,
    reportFailure
  );
  return (
    database && {
      info: { ...describeNotionDatabase(database), parentLabel: undefined },
      parent: database.parent,
    }
  );
}

async function labelParent(
  token: string,
  databaseId: string,
  parent: NotionApiParent,
  titles: ParentPageTitles,
  { priority, record, signal }: DiscoveryReport
): Promise<string | undefined> {
  const parentLabel = await fetchContainingPageTitle(token, parent, titles, {
    priority,
    signal,
  });
  if (parentLabel === undefined) {
    recordUnresolvedParent(record, databaseId, parent);
  }
  return parentLabel;
}

async function resolveDatabaseParentLabel(
  token: string,
  databaseId: string,
  knownParents: ReadonlyMap<string, NotionApiParent>,
  titles: ParentPageTitles,
  report: DiscoveryReport
): Promise<string | undefined> {
  if (knownParents.has(databaseId)) {
    return labelParent(
      token,
      databaseId,
      knownParents.get(databaseId),
      titles,
      report
    );
  }
  const database = await fetchNotionDatabase(
    token,
    databaseId,
    report,
    report.record,
    report.reportFailure
  );
  return (
    database && labelParent(token, databaseId, database.parent, titles, report)
  );
}

async function addParentLabelsToCollisions(
  token: string,
  options: readonly NotionDatabaseOption[],
  knownParents: ReadonlyMap<string, NotionApiParent>,
  report: DiscoveryReport,
  titles: ParentPageTitles = new Map(),
  parentLabels: ReadonlyMap<string, string | undefined> = new Map()
): Promise<{ options: NotionDatabaseOption[]; unresolved: boolean }> {
  const labeled = options.map((option) => {
    const parentLabel = parentLabels.get(option.databaseId);
    return parentLabel ? { ...option, parentLabel } : option;
  });
  const pending = [
    ...new Set(collidingOptions(labeled).map(({ databaseId }) => databaseId)),
  ].filter((databaseId) => !parentLabels.has(databaseId));
  if (pending.length === 0) {
    return {
      options: labeled,
      unresolved: [...parentLabels.values()].includes(undefined),
    };
  }
  const resolved = await Promise.all(
    pending.map(
      async (databaseId) =>
        [
          databaseId,
          await resolveDatabaseParentLabel(
            token,
            databaseId,
            knownParents,
            titles,
            report
          ),
        ] as const
    )
  );
  return addParentLabelsToCollisions(
    token,
    options,
    knownParents,
    report,
    titles,
    new Map([...parentLabels, ...resolved])
  );
}

async function resolveSearchedOptions(
  token: string,
  sources: readonly RawNotionSource[],
  report: DiscoveryReport,
  databases: Map<string, FetchedNotionDatabase | undefined>,
  titles: ParentPageTitles
): Promise<{ incomplete: boolean; options: NotionDatabaseOption[] }> {
  const standalone = standaloneOptions(sources);
  const detailed = sources.filter(
    ({ dataSourceId }) => !standalone.has(dataSourceId)
  );
  const missing = [
    ...new Set(detailed.map(({ databaseId }) => databaseId)),
  ].filter((databaseId) => !databases.has(databaseId));
  await Promise.all(
    missing.map(async (databaseId) => {
      const database = await fetchNotionDatabaseDetail(
        token,
        databaseId,
        report
      );
      databases.set(databaseId, database);
    })
  );
  const detailedOptions = new Map(
    composeDestinationLabels(
      detailed,
      new Map([...databases].map(([id, database]) => [id, database?.info])),
      report.record
    ).map((option) => [option.dataSourceId, option])
  );
  const knownParents = new Map<string, NotionApiParent>();
  for (const { databaseId, databaseParent } of sources) {
    if (databaseParent && !knownParents.has(databaseId)) {
      knownParents.set(databaseId, databaseParent);
    }
  }
  for (const [databaseId, database] of databases) {
    if (database) {
      knownParents.set(databaseId, database.parent);
    }
  }
  const { options, unresolved } = await addParentLabelsToCollisions(
    token,
    sources.flatMap(
      ({ dataSourceId }) =>
        standalone.get(dataSourceId) ?? detailedOptions.get(dataSourceId) ?? []
    ),
    knownParents,
    report,
    titles
  );
  return {
    incomplete: unresolved || [...databases.values()].includes(undefined),
    options,
  };
}

export async function finishNotionSearch(
  token: string,
  origin: RequestOrigin,
  sources: Map<string, RawNotionSource>,
  record: RecordDiscoveryDiagnostic | undefined,
  databases: Map<string, FetchedNotionDatabase | undefined>,
  titles: ParentPageTitles,
  error?: NotionError
): Promise<NotionResult<NotionDatabaseSearch>> {
  if (error && sources.size === 0) {
    return Result.fail(error);
  }
  const failures = error ? [error] : [];
  const search = await resolveSearchedOptions(
    token,
    [...sources.values()],
    {
      ...origin,
      record,
      reportFailure: (reported) => failures.push(reported),
    },
    databases,
    titles
  );
  const failure = firstConnectionFailure(failures);
  return Result.succeed({
    ...(failure && { failure }),
    incomplete: search.incomplete || Boolean(error),
    options: omitAmbiguousDestinations(search.options, record),
  });
}
