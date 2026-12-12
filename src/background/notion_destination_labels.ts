import type {
  NotionDatabaseDestination,
  NotionDatabaseOption,
  NotionError,
} from "@/schemas/notion";
import {
  notionDestinationDetails,
  notionDestinationId,
  notionDestinationKey,
} from "@/utils/notion_destination";
import type { RecordDiscoveryDiagnostic } from "./notion_destination_diagnostics";
import {
  type DiscoveryReport,
  fetchNotionDatabaseInfo,
  fetchNotionSourceIcon,
  type NotionDatabaseInfo,
  type ParentPageTitles,
  type RawNotionSource,
} from "./notion_destination_fetch";
import type { NotionRequestPriority } from "./notion_request_lane";

const CONNECTION_FAILURE_KINDS = [
  "unauthorized",
  "rate-limited",
  "overloaded",
  "network",
] as const satisfies readonly NotionError["kind"][];

type NotionLabeledOptions = {
  options: NotionDatabaseOption[];
  unlabeledDatabases: ReadonlySet<string>;
};
export type NotionNamedDestinations = NotionLabeledOptions & {
  failure?: NotionError;
  unreachableDatabases: ReadonlySet<string>;
};

function visibleDestinationName(option: NotionDatabaseOption): string {
  const details = notionDestinationDetails(
    option.label,
    option.sourceName,
    option.parentLabel
  );
  return notionDestinationKey(option.label, details);
}

function withSourceIcon(
  option: NotionDatabaseOption,
  icon: NotionDatabaseOption["icon"]
): NotionDatabaseOption {
  return icon ? { ...option, icon } : option;
}

export function composeDestinationLabels(
  sources: readonly RawNotionSource[],
  infos: ReadonlyMap<string, NotionDatabaseInfo | undefined>,
  record?: RecordDiscoveryDiagnostic
): NotionDatabaseOption[] {
  return sources.flatMap((source) => {
    const info = infos.get(source.databaseId);
    if (!info) {
      return [];
    }
    if (!(info.title && info.sourceNames.has(source.dataSourceId))) {
      record?.({
        databaseId: source.databaseId,
        dataSourceId: source.dataSourceId,
        reason: info.title
          ? "source-missing-from-database"
          : "database-title-empty",
      });
      return [];
    }
    const sourceName =
      info.sourceNames.get(source.dataSourceId) || source.ownTitle;
    return [
      withSourceIcon(
        {
          databaseId: source.databaseId,
          dataSourceId: source.dataSourceId,
          ...(info.icon && { icon: info.icon }),
          label: info.title,
          ...(info.parentLabel && { parentLabel: info.parentLabel }),
          ...(info.url && { url: info.url }),
          ...(sourceName && { sourceName }),
        },
        source.icon
      ),
    ];
  });
}

function countVisibleNames(
  options: readonly NotionDatabaseOption[]
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const option of options) {
    const visibleName = visibleDestinationName(option);
    counts.set(visibleName, (counts.get(visibleName) ?? 0) + 1);
  }
  return counts;
}

export function collidingOptions(
  options: readonly NotionDatabaseOption[]
): NotionDatabaseOption[] {
  const counts = countVisibleNames(options);
  return options.filter(
    (option) => (counts.get(visibleDestinationName(option)) ?? 0) > 1
  );
}

export function omitAmbiguousDestinations<T extends NotionDatabaseOption>(
  options: readonly T[],
  record?: RecordDiscoveryDiagnostic
): T[] {
  const visibleNameCounts = countVisibleNames(options);
  return options.filter((option) => {
    const count = visibleNameCounts.get(visibleDestinationName(option)) ?? 0;
    if (count > 1) {
      record?.({
        collisionCount: count - 1,
        databaseId: option.databaseId,
        dataSourceId: option.dataSourceId,
        reason: "display-name-collision",
      });
    }
    return count === 1;
  });
}

function isConnectionFailure({ kind }: NotionError): boolean {
  return CONNECTION_FAILURE_KINDS.some((connection) => connection === kind);
}

export function firstConnectionFailure(
  failures: readonly NotionError[]
): NotionError | undefined {
  return CONNECTION_FAILURE_KINDS.flatMap((kind) =>
    failures.filter((failure) => failure.kind === kind)
  ).at(0);
}

async function resolveNotionOptions(
  token: string,
  sources: readonly RawNotionSource[],
  report: DiscoveryReport
): Promise<NotionLabeledOptions & { incomplete: boolean }> {
  const databaseIds = [...new Set(sources.map(({ databaseId }) => databaseId))];
  const titles: ParentPageTitles = new Map();
  const infos = new Map(
    await Promise.all(
      databaseIds.map(
        async (databaseId) =>
          [
            databaseId,
            await fetchNotionDatabaseInfo(token, databaseId, titles, report),
          ] as const
      )
    )
  );
  const options = composeDestinationLabels(sources, infos, report.record);
  return {
    incomplete: [...infos.values()].some(
      (info) => info?.parentLabel === undefined
    ),
    options: await Promise.all(
      options.map(async (option) =>
        withSourceIcon(
          option,
          await fetchNotionSourceIcon(token, option, report)
        )
      )
    ),
    unlabeledDatabases: new Set(
      [...infos]
        .filter(([, info]) => info && info.parentLabel === undefined)
        .map(([databaseId]) => databaseId)
    ),
  };
}

export async function resolveNotionDestinations(
  token: string,
  destinations: NotionDatabaseDestination[],
  priority: NotionRequestPriority = "foreground"
): Promise<NotionNamedDestinations> {
  const sources = [
    ...new Map(
      destinations.map((destination) => [
        notionDestinationId(destination),
        destination,
      ])
    ).values(),
  ];
  const failures: { databaseId: string; error: NotionError }[] = [];
  const { options, unlabeledDatabases } = await resolveNotionOptions(
    token,
    sources,
    {
      priority,
      reportFailure: (error, databaseId) =>
        failures.push({ databaseId, error }),
    }
  );
  const failure = firstConnectionFailure(failures.map(({ error }) => error));
  return {
    ...(failure && { failure }),
    options,
    unlabeledDatabases,
    unreachableDatabases: new Set(
      failures
        .filter(({ error }) => isConnectionFailure(error))
        .map(({ databaseId }) => databaseId)
    ),
  };
}
