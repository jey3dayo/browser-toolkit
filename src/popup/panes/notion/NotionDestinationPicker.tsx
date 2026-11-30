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
import { displayDestinationLabel } from "@/popup/panes/notion/destinationLabel";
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

function destinationDetails({
  label,
  parentLabel,
  sourceName,
}: NotionDatabaseOption): string {
  return [sourceName, parentLabel]
    .filter((name) => name && !label.includes(name))
    .join(" · ");
}

function matchesDestination(
  option: NotionDatabaseOption,
  query: string
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return [
    displayDestinationLabel(option.label),
    option.sourceName,
    option.parentLabel,
  ].some((label) => label?.toLocaleLowerCase().includes(needle));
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
            meta={destinationDetails(current) || undefined}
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
  const candidates = destinations.status === "ready" ? destinations.value : [];
  const matches = candidates.filter((option) =>
    matchesDestination(option, query)
  );
  const select = useCallback(
    (value: string) => {
      const destination = matches.find(
        ({ dataSourceId }) => dataSourceId === value
      );
      if (destination) {
        onChoose(destination);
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
        options={matches.map((option) => ({
          disabled: option.identifiable === false,
          label: <NotionDestinationOption option={option} />,
          text: displayDestinationLabel(option.label),
          value: option.dataSourceId,
        }))}
        query={query}
      />
      <NotionDestinationSearchFeedback
        lookup={destinations}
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
  hasMatches,
}: {
  lookup: DestinationLookup;
  hasMatches: boolean;
}): React.JSX.Element | null {
  switch (lookup.status) {
    case "loading":
      return <Hint role="status">{t("notionPane.loading")}</Hint>;
    case "error":
      return <NotionErrorNotice error={lookup.error} />;
    case "ready":
      if (lookup.value.length === 0) {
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
  option,
}: {
  option: NotionDatabaseOption;
}): React.JSX.Element {
  const details = destinationDetails(option);
  return (
    <>
      <Icon aria-hidden="true" name="table" size={16} />
      <Stack spacing="small">
        <span>{displayDestinationLabel(option.label)}</span>
        {details ? <Hint>{details}</Hint> : null}
        {option.identifiable === false ? (
          <Hint>{t("settings.notion.ambiguousDestination")}</Hint>
        ) : null}
      </Stack>
    </>
  );
}
