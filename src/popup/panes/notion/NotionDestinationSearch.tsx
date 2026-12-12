import { Result } from "@praha/byethrow";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { SearchSelect } from "@/components/shared/Select";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionStaleNotice } from "@/popup/panes/notion/NotionStaleNotice";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import {
  mergeDestinationOptions,
  useDestinationQuerySearch,
} from "@/popup/panes/notion/useDestinationQuerySearch";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseOption,
  NotionError,
  NotionStale,
} from "@/schemas/notion";
import { isNotionAuthError } from "@/utils/notion_auth_error";
import {
  notionDestinationDetails,
  notionDestinationId,
} from "@/utils/notion_destination";
import { canRetryNotionError } from "@/utils/notion_rate_limit";

type DestinationLookup =
  | { status: "loading" }
  | { status: "error"; error: NotionError }
  | {
      status: "ready";
      hasMore?: boolean;
      incomplete: boolean;
      resolving: boolean;
      stale?: NotionStale;
      value: NotionDatabaseOption[];
    };

type SelectableDestination = {
  details: string;
  label: string;
  option: NotionDatabaseOption;
};

function selectableDestinations(
  options: NotionDatabaseOption[]
): SelectableDestination[] {
  return options.map((option) => ({
    details: notionDestinationDetails(
      option.label,
      option.sourceName,
      option.parentLabel
    ),
    label: option.label,
    option,
  }));
}

function searchableDestinationText(text: string): string {
  return text.replace(/\s+/gu, " ").trim().toLocaleLowerCase();
}

function matchesDestination(
  destination: SelectableDestination,
  query: string
): boolean {
  return searchableDestinationText(
    `${destination.label} ${destination.details}`
  ).includes(searchableDestinationText(query));
}

function useDestinationLookup(
  runtime: PopupRuntime,
  savedToken: string | null
) {
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const answeredAttempt = useRef(0);
  const expand = useCallback(() => setExpanded(true), []);
  const [loaded, setLoaded] = useState<{
    attempt: number;
    expanded: boolean;
    lookup: DestinationLookup;
    runtime: PopupRuntime;
    savedToken: string;
  } | null>(null);
  const refresh = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    if (!savedToken) {
      return;
    }
    let active = true;
    const publish = (next: DestinationLookup) => {
      if (active) {
        answeredAttempt.current = attempt;
        setLoaded({ attempt, expanded, lookup: next, runtime, savedToken });
      }
    };
    const load = async () => {
      const first = await sendNotionRequest(runtime, {
        action: "notionListDatabases",
        allowStale: true,
        ...(!expanded && { preview: true }),
        ...(attempt !== answeredAttempt.current && { refresh: true }),
      });
      if (Result.isFailure(first)) {
        publish({ error: first.error, status: "error" });
        return;
      }
      const { incomplete, options, resolving, stale } = first.value;
      publish({
        hasMore: first.value.hasMore,
        incomplete,
        resolving: resolving === true,
        stale,
        status: "ready",
        value: options,
      });
      if (!(active && resolving)) {
        return;
      }
      const settled = await sendNotionRequest(runtime, {
        action: "notionListDatabases",
        allowStale: true,
        ...(!expanded && { preview: true }),
        settle: true,
      });
      publish(
        Result.isFailure(settled)
          ? {
              incomplete: true,
              resolving: false,
              stale,
              status: "ready",
              value: options,
            }
          : {
              hasMore: settled.value.hasMore,
              incomplete: settled.value.incomplete,
              resolving: false,
              stale: settled.value.stale,
              status: "ready",
              value: settled.value.options,
            }
      );
    };
    load();
    return () => {
      active = false;
    };
  }, [attempt, expanded, runtime, savedToken]);

  let lookup: DestinationLookup = { status: "loading" };
  if (!savedToken) {
    lookup = { error: { kind: "token-missing" }, status: "error" };
  } else if (
    loaded?.attempt === attempt &&
    loaded.runtime === runtime &&
    loaded.savedToken === savedToken
  ) {
    lookup =
      expanded && !loaded.expanded && loaded.lookup.status === "ready"
        ? { ...loaded.lookup, hasMore: false, resolving: true }
        : loaded.lookup;
  }
  return { attempt, expand, lookup, refresh };
}

export function NotionDestinationSearch({
  disabled,
  id,
  onCancel,
  onChoose,
  onOpenTokenSettings,
  onRefreshCurrent,
  runtime,
  savedToken,
  showStaleReason,
}: {
  disabled: boolean;
  id: string;
  onCancel?: () => void;
  onChoose: (destination: NotionDatabaseOption) => void;
  onOpenTokenSettings: () => void;
  onRefreshCurrent: () => void;
  runtime: PopupRuntime;
  savedToken: string | null;
  showStaleReason: boolean;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const {
    attempt,
    expand,
    lookup: destinations,
    refresh,
  } = useDestinationLookup(runtime, savedToken);
  const serverSearch = useDestinationQuerySearch(
    runtime,
    savedToken,
    attempt,
    query
  );
  const onRefresh = useCallback(() => {
    input.current?.focus();
    refresh();
    onRefreshCurrent();
  }, [refresh, onRefreshCurrent]);
  const candidates =
    destinations.status === "ready"
      ? selectableDestinations(
          mergeDestinationOptions(destinations.value, serverSearch.options)
        )
      : [];
  const stale =
    destinations.status === "ready" ? destinations.stale : undefined;
  const matches = candidates.filter((destination) =>
    matchesDestination(destination, query)
  );
  const select = useCallback(
    (value: string) => {
      const destination = matches.find(
        ({ option }) => notionDestinationId(option) === value
      );
      if (destination) {
        onChoose(destination.option);
      }
    },
    [matches, onChoose]
  );
  const clearQuery = useCallback(() => {
    setQuery("");
    input.current?.focus();
  }, []);
  const cancelOnEscape = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (
        onCancel &&
        event.key === "Escape" &&
        !event.nativeEvent.isComposing
      ) {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    },
    [onCancel]
  );
  useEffect(() => {
    if (onCancel) {
      input.current?.focus();
    }
  }, [onCancel]);
  const searchId = `${id}-search`;

  return (
    <Stack id={id} onKeyDownCapture={cancelOnEscape} spacing="small">
      <SearchSelect
        disabled={disabled}
        id={searchId}
        inputRef={input}
        label={t("settings.notion.searchDestination")}
        onSearch={setQuery}
        onSelect={select}
        optionClassName="notion-destination-option"
        options={matches.map(({ details, label, option }) => ({
          label: <NotionDestinationOption details={details} label={label} />,
          text: [label, details].filter(Boolean).join(" · "),
          value: notionDestinationId(option),
        }))}
        query={query}
      />
      <NotionDestinationSearchHints
        hasCandidates={candidates.length > 0}
        lookup={destinations}
        searching={serverSearch.searching}
        searchIncomplete={serverSearch.incomplete}
        stale={
          stale && (showStaleReason ? stale : { fetchedAt: stale.fetchedAt })
        }
      />
      <NotionDestinationSearchFeedback
        lookup={destinations}
        hasCandidates={candidates.length > 0}
        hasMatches={matches.length > 0}
        searchIncomplete={serverSearch.incomplete}
        searching={serverSearch.searching}
      />
      <ButtonRow>
        {destinations.status === "ready" && destinations.hasMore ? (
          <Button
            disabled={disabled}
            onClick={expand}
            type="button"
            variant="outline"
          >
            {t("settings.notion.showAllDestinations")}
          </Button>
        ) : null}
        {destinations.status === "error" &&
        isNotionAuthError(destinations.error) ? (
          <Button onClick={onOpenTokenSettings} type="button" variant="primary">
            {t("settings.notion.returnToConnectionSettings")}
          </Button>
        ) : null}
        {destinations.status === "error" &&
        !canRetryNotionError(destinations.error) ? null : (
          <Button
            disabled={disabled || destinations.status === "loading"}
            onClick={onRefresh}
            type="button"
            variant="outline"
          >
            {t(
              destinations.status === "error"
                ? "notionPane.retry"
                : "settings.notion.refresh"
            )}
          </Button>
        )}
        {onCancel ? (
          <Button onClick={onCancel} type="button" variant="outline">
            {t("notionPane.keepEditing")}
          </Button>
        ) : null}
        {query ? (
          <Button onClick={clearQuery} type="button" variant="ghost">
            {t("settings.notion.clearDestinationSearch")}
          </Button>
        ) : null}
      </ButtonRow>
    </Stack>
  );
}

function NotionDestinationSearchHints({
  hasCandidates,
  lookup,
  searching,
  searchIncomplete,
  stale,
}: {
  hasCandidates: boolean;
  lookup: DestinationLookup;
  searching: boolean;
  searchIncomplete: boolean;
  stale: NotionStale | undefined;
}): React.JSX.Element {
  const ready = lookup.status === "ready" ? lookup : null;
  return (
    <>
      {hasCandidates && !ready?.hasMore ? (
        <Hint>{t("settings.notion.destinationMissingHint")}</Hint>
      ) : null}
      {ready && (ready.incomplete || searchIncomplete) ? (
        <Hint role="status">{t("settings.notion.destinationIncomplete")}</Hint>
      ) : null}
      {ready && searching ? (
        <Hint role="status">{t("settings.notion.destinationSearching")}</Hint>
      ) : null}
      {ready?.resolving && !searching ? (
        <Hint role="status">{t("settings.notion.destinationResolving")}</Hint>
      ) : null}
      {stale ? <NotionStaleNotice stale={stale} /> : null}
    </>
  );
}

function NotionDestinationSearchFeedback({
  lookup,
  hasCandidates,
  hasMatches,
  searchIncomplete,
  searching,
}: {
  lookup: DestinationLookup;
  hasCandidates: boolean;
  hasMatches: boolean;
  searchIncomplete: boolean;
  searching: boolean;
}): React.JSX.Element | null {
  switch (lookup.status) {
    case "loading":
      return <ProgressStatus label={t("notionPane.loading")} standalone />;
    case "error":
      return <NotionErrorNotice error={lookup.error} />;
    case "ready":
      if (lookup.resolving || searching || lookup.hasMore) {
        return null;
      }
      if ((lookup.incomplete || searchIncomplete) && !hasMatches) {
        return null;
      }
      if (!hasCandidates) {
        return <Hint role="status">{t("settings.notion.noDestinations")}</Hint>;
      }
      return hasMatches ? null : (
        <Hint role="status">{t("settings.notion.destinationNoMatch")}</Hint>
      );
    default:
      return null;
  }
}

function NotionDestinationOption({
  details,
  label,
}: {
  details: string;
  label: string;
}): React.JSX.Element {
  return (
    <>
      <Icon aria-hidden="true" name="table" size={16} />
      <Stack spacing="small">
        <span>{label}</span>
        {details ? <Hint>{details}</Hint> : null}
      </Stack>
    </>
  );
}
