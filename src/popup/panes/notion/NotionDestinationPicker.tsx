import { Result } from "@praha/byethrow";
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ListItemRow } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { SearchSelect } from "@/components/shared/Select";
import { Hint, PaneSubtitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { displayDestinationLabel } from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionStaleNotice } from "@/popup/panes/notion/NotionStaleNotice";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseOption,
  NotionError,
  NotionStale,
} from "@/schemas/notion";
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
      incomplete: boolean;
      stale?: NotionStale;
      value: NotionDatabaseOption[];
    };

type DestinationPickerProps = {
  current: NotionDatabaseOption | null;
  disabled: boolean;
  onChoose: (destination: NotionDatabaseOption) => void;
  onRefreshCurrent: () => void;
  runtime: PopupRuntime;
  savedToken: string | null;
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

type DestinationPickerView = "closed" | "template" | "search";

export function NotionDestinationPicker({
  current,
  disabled,
  onChoose,
  onRefreshCurrent,
  runtime,
  savedToken,
}: DestinationPickerProps): React.JSX.Element {
  const id = useId();
  const trigger = useRef<HTMLElement | null>(null);
  const restoreFocus = useRef(false);
  const [view, setView] = useState<DestinationPickerView>("closed");
  const close = useCallback(() => {
    restoreFocus.current = true;
    setView("closed");
  }, []);
  const choose = useCallback(
    (option: NotionDatabaseOption) => {
      trigger.current?.focus();
      restoreFocus.current = !current;
      setView("closed");
      onChoose(option);
    },
    [current, onChoose]
  );
  const openSearch = useCallback(() => setView("search"), []);
  const toggleTemplate = useCallback(() => {
    setView((previous) => (previous === "template" ? "closed" : "template"));
  }, []);
  const toggleSearch = useCallback(() => {
    if (view === "search") {
      close();
    } else {
      openSearch();
    }
  }, [close, openSearch, view]);

  useEffect(() => {
    if (view === "closed" && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [view]);

  if (!current && view !== "search") {
    return (
      <NotionCreationMethod
        connectRef={trigger}
        disabled={disabled || !savedToken}
        id={`${id}-template`}
        onConnect={openSearch}
        onToggleTemplate={toggleTemplate}
        showTemplate={view === "template"}
      />
    );
  }

  return (
    <Stack spacing="small">
      {current ? (
        <Field label={t("settings.notion.destination")}>
          <CurrentNotionDestination
            changeAction={
              <Button
                aria-controls={view === "search" ? id : undefined}
                aria-expanded={view === "search"}
                disabled={disabled}
                onClick={toggleSearch}
                ref={trigger}
                size="small"
                type="button"
                variant="ghost"
              >
                {t("settings.notion.changeDestination")}
              </Button>
            }
            current={current}
          />
        </Field>
      ) : null}
      {view === "search" ? (
        <NotionDestinationSearch
          cancelLabel={t(
            current
              ? "notionPane.keepEditing"
              : "settings.notion.returnToCreation"
          )}
          disabled={disabled || !savedToken}
          id={id}
          onCancel={close}
          onChoose={choose}
          onRefreshCurrent={onRefreshCurrent}
          runtime={runtime}
          savedToken={savedToken}
          showStaleReason={!current}
        />
      ) : null}
    </Stack>
  );
}

function NotionCreationMethod({
  connectRef,
  disabled,
  id,
  onConnect,
  onToggleTemplate,
  showTemplate,
}: {
  connectRef: React.Ref<HTMLElement>;
  disabled: boolean;
  id: string;
  onConnect: () => void;
  onToggleTemplate: () => void;
  showTemplate: boolean;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      <PaneSubtitle>{t("settings.notion.articles")}</PaneSubtitle>
      {showTemplate ? (
        <Hint id={id} role="status">
          {t("settings.notion.duplicateTemplateInstructions")}
        </Hint>
      ) : null}
      <ButtonRow>
        <Button
          aria-describedby={showTemplate ? id : undefined}
          disabled={disabled}
          onClick={onConnect}
          ref={connectRef}
          type="button"
          variant="primary"
        >
          {t("settings.notion.connectExistingDatabase")}
        </Button>
        <Button
          aria-controls={showTemplate ? id : undefined}
          aria-expanded={showTemplate}
          onClick={onToggleTemplate}
          type="button"
          variant="outline"
        >
          {t("settings.notion.duplicateTemplate")}
        </Button>
      </ButtonRow>
    </Stack>
  );
}

function CurrentNotionDestination({
  changeAction,
  current,
}: {
  changeAction: React.ReactNode;
  current: NotionDatabaseOption;
}): React.JSX.Element {
  const label = displayDestinationLabel(current.label);
  return (
    <ListItemRow
      className="notion-current-destination"
      leading={<Icon aria-hidden="true" name="table" size={16} />}
      meta={
        notionDestinationDetails(
          label,
          current.sourceName,
          current.parentLabel
        ) || undefined
      }
      title={label}
      actions={
        <ButtonRow>
          {current.url ? (
            <a
              className="btn btn-ghost btn-small"
              href={current.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {t("notionPane.openPage")}
            </a>
          ) : null}
          {changeAction}
        </ButtonRow>
      }
    />
  );
}

function useDestinationSearch(
  runtime: PopupRuntime,
  savedToken: string | null
) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{
    attempt: number;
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
    sendNotionRequest(runtime, {
      action: "notionListDatabases",
      allowStale: true,
      ...(attempt > 0 && { refresh: true }),
    }).then((result) => {
      if (active) {
        const lookup: DestinationLookup = Result.isFailure(result)
          ? { error: result.error, status: "error" }
          : {
              incomplete: result.value.incomplete,
              stale: result.value.stale,
              status: "ready",
              value: result.value.options,
            };
        setLoaded({ attempt, lookup, runtime, savedToken });
      }
    });
    return () => {
      active = false;
    };
  }, [attempt, runtime, savedToken]);

  let lookup: DestinationLookup = { status: "loading" };
  if (!savedToken) {
    lookup = { error: { kind: "token-missing" }, status: "error" };
  } else if (
    loaded?.attempt === attempt &&
    loaded.runtime === runtime &&
    loaded.savedToken === savedToken
  ) {
    ({ lookup } = loaded);
  }
  return { lookup, refresh };
}

function NotionDestinationSearch({
  cancelLabel,
  disabled,
  id,
  onCancel,
  onChoose,
  onRefreshCurrent,
  runtime,
  savedToken,
  showStaleReason,
}: Omit<DestinationPickerProps, "current"> & {
  cancelLabel: string;
  id: string;
  onCancel: () => void;
  showStaleReason: boolean;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const { lookup: destinations, refresh } = useDestinationSearch(
    runtime,
    savedToken
  );
  const onRefresh = useCallback(() => {
    refresh();
    onRefreshCurrent();
  }, [refresh, onRefreshCurrent]);
  const candidates =
    destinations.status === "ready"
      ? selectableDestinations(destinations.value)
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
      if (event.key === "Escape" && !event.nativeEvent.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    },
    [onCancel]
  );
  useEffect(() => {
    input.current?.focus();
  }, []);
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
      {destinations.status === "ready" && destinations.incomplete ? (
        <Hint role="status">{t("settings.notion.destinationIncomplete")}</Hint>
      ) : null}
      {stale ? (
        <NotionStaleNotice
          stale={showStaleReason ? stale : { fetchedAt: stale.fetchedAt }}
        />
      ) : null}
      <NotionDestinationSearchFeedback
        lookup={destinations}
        hasMatches={matches.length > 0}
      />
      <ButtonRow>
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
        <Button onClick={onCancel} type="button" variant="outline">
          {cancelLabel}
        </Button>
        {query ? (
          <Button onClick={clearQuery} type="button" variant="ghost">
            {t("settings.notion.clearDestinationSearch")}
          </Button>
        ) : null}
      </ButtonRow>
    </Stack>
  );
}

function NotionDestinationSearchFeedback({
  lookup,
  hasMatches,
}: {
  lookup: DestinationLookup;
  hasMatches: boolean;
}): React.JSX.Element | null {
  switch (lookup.status) {
    case "loading":
      return <ProgressStatus label={t("notionPane.loading")} standalone />;
    case "error":
      return <NotionErrorNotice error={lookup.error} />;
    case "ready":
      if (lookup.incomplete && !hasMatches) {
        return null;
      }
      if (!lookup.value.length) {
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
