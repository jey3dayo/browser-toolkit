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
import { SearchSelect } from "@/components/shared/Select";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  displayDestinationLabel,
  readDestinationName,
} from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import type { NotionDatabaseOption, NotionError } from "@/schemas/notion";

export type DestinationLookup =
  | { status: "loading" }
  | { status: "error"; error: NotionError }
  | { status: "ready"; value: NotionDatabaseOption[] };

type DestinationPickerProps = {
  current: NotionDatabaseOption | null;
  destinations: DestinationLookup;
  disabled: boolean;
  onChoose: (destination: NotionDatabaseOption) => void;
  onRefresh: () => void;
};

type SelectableDestination = {
  details: string;
  label: string;
  option: NotionDatabaseOption;
};

function destinationDetails(
  label: string,
  sourceName: string | undefined,
  parentLabel: string | undefined
): string {
  return [sourceName, parentLabel]
    .filter((name): name is string => Boolean(name && !label.includes(name)))
    .join(" · ");
}

function destinationKey(destination: SelectableDestination): string {
  return `${destination.label}\u0000${destination.details}`;
}

function selectableDestinations(
  options: NotionDatabaseOption[]
): SelectableDestination[] {
  const normalized = options.flatMap((option) => {
    if (option.identifiable === false || option.unnamed === true) {
      return [];
    }
    const label = readDestinationName(option.label);
    if (!label) {
      return [];
    }
    const details = destinationDetails(
      label,
      readDestinationName(option.sourceName),
      readDestinationName(option.parentLabel)
    );
    return [{ details, label, option }];
  });
  const visibleLabels = new Map<string, number>();
  for (const destination of normalized) {
    const key = destinationKey(destination);
    visibleLabels.set(key, (visibleLabels.get(key) ?? 0) + 1);
  }
  return normalized.filter(
    (destination) => visibleLabels.get(destinationKey(destination)) === 1
  );
}

function matchesDestination(
  destination: SelectableDestination,
  query: string
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return `${destination.label} ${destination.details}`
    .toLocaleLowerCase()
    .includes(needle);
}

export function NotionDestinationPicker({
  current,
  destinations,
  disabled,
  onChoose,
  onRefresh,
}: DestinationPickerProps): React.JSX.Element {
  const id = useId();
  const trigger = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  const choose = useCallback(
    (option: NotionDatabaseOption) => {
      close();
      onChoose(option);
    },
    [close, onChoose]
  );
  const toggle = useCallback(() => {
    if (open) {
      close();
    } else {
      setOpen(true);
    }
  }, [close, open]);

  return (
    <Stack spacing="small">
      <Field label={t("settings.notion.destination")}>
        {current ? (
          <ListItemRow
            leading={<Icon aria-hidden="true" name="table" size={16} />}
            meta={
              destinationDetails(
                displayDestinationLabel(current.label),
                readDestinationName(current.sourceName),
                readDestinationName(current.parentLabel)
              ) || undefined
            }
            title={displayDestinationLabel(current.label)}
            actions={
              current.url ? (
                <a
                  className="btn btn-ghost"
                  href={current.url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {t("notionPane.openPage")}
                </a>
              ) : undefined
            }
          />
        ) : null}
        <ButtonRow>
          <Button
            aria-controls={open ? id : undefined}
            aria-expanded={open}
            className="notion-select-trigger"
            disabled={disabled}
            onClick={toggle}
            ref={trigger}
            type="button"
            variant="ghost"
          >
            {t(
              current
                ? "settings.notion.changeDestination"
                : "settings.notion.chooseDestination"
            )}
          </Button>
        </ButtonRow>
      </Field>
      {open ? (
        <NotionDestinationSearch
          destinations={destinations}
          disabled={disabled}
          id={id}
          onCancel={close}
          onChoose={choose}
          onRefresh={onRefresh}
        />
      ) : null}
    </Stack>
  );
}

function NotionDestinationSearch({
  destinations,
  disabled,
  id,
  onCancel,
  onChoose,
  onRefresh,
}: Omit<DestinationPickerProps, "current"> & {
  id: string;
  onCancel: () => void;
}): React.JSX.Element {
  const input = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const candidates =
    destinations.status === "ready"
      ? selectableDestinations(destinations.value)
      : [];
  const matches = candidates.filter((destination) =>
    matchesDestination(destination, query)
  );
  const select = useCallback(
    (value: string) => {
      const destination = matches.find(
        ({ option }) => option.dataSourceId === value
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
          text: label,
          value: option.dataSourceId,
        }))}
        query={query}
      />
      <NotionDestinationSearchFeedback
        lookup={destinations}
        hasCandidates={candidates.length > 0}
        hasMatches={matches.length > 0}
      />
      <ButtonRow>
        {query ? (
          <Button onClick={clearQuery} type="button" variant="ghost">
            {t("settings.notion.clearDestinationSearch")}
          </Button>
        ) : null}
        <Button
          disabled={disabled || destinations.status === "loading"}
          onClick={onRefresh}
          type="button"
          variant="ghost"
        >
          {t(
            destinations.status === "error"
              ? "notionPane.retry"
              : "settings.notion.refresh"
          )}
        </Button>
        <Button onClick={onCancel} type="button" variant="ghost">
          {t("settings.notion.cancel")}
        </Button>
      </ButtonRow>
    </Stack>
  );
}

function NotionDestinationSearchFeedback({
  lookup,
  hasCandidates,
  hasMatches,
}: {
  lookup: DestinationLookup;
  hasCandidates: boolean;
  hasMatches: boolean;
}): React.JSX.Element | null {
  switch (lookup.status) {
    case "loading":
      return <Hint role="status">{t("notionPane.loading")}</Hint>;
    case "error":
      return <NotionErrorNotice error={lookup.error} />;
    case "ready":
      if (!hasCandidates) {
        return (
          <Hint role="status">
            {t(
              lookup.value.length === 0
                ? "settings.notion.noDestinations"
                : "settings.notion.ambiguousDestination"
            )}
          </Hint>
        );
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
