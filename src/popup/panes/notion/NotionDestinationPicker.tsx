import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Fieldset } from "@/components/shared/Fieldset";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { displayDestinationLabel } from "@/popup/panes/notion/destinationLabel";
import { NotionDestinationSearch } from "@/popup/panes/notion/NotionDestinationSearch";
import { TruncatedText } from "@/popup/panes/notion/NotionFieldRow";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionDatabaseOption } from "@/schemas/notion";
import {
  notionDatabaseUrl,
  notionDestinationDetails,
} from "@/utils/notion_destination";

type DestinationPickerProps = {
  current: NotionDatabaseOption | null;
  disabled: boolean;
  notices?: React.ReactNode;
  onChoose: (destination: NotionDatabaseOption) => void;
  onOpenTokenSettings: () => void;
  onRefreshCurrent: () => void;
  runtime: PopupRuntime;
  savedToken: string | null;
};

type DestinationPickerView = "closed" | "search";

export function NotionDestinationPicker({
  current,
  disabled,
  notices,
  onChoose,
  onOpenTokenSettings,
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

  const labelId = `${id}-label`;
  let body: React.ReactNode;
  if (!current && view !== "search") {
    body = (
      <NotionCreationMethod
        connectRef={trigger}
        disabled={disabled || !savedToken}
        onConnect={openSearch}
      />
    );
  } else {
    body = (
      <>
        {current ? (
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
            onOpenTokenSettings={onOpenTokenSettings}
            onRefreshCurrent={onRefreshCurrent}
            runtime={runtime}
            savedToken={savedToken}
            showStaleReason={!current}
          />
        ) : null}
      </>
    );
  }

  return (
    <Fieldset aria-labelledby={labelId} className="notion-setting-row">
      <span className="notion-setting-label" id={labelId}>
        {t("settings.notion.destination")}
      </span>
      <div className="notion-setting-control">
        {body}
        {notices}
      </div>
    </Fieldset>
  );
}

function NotionCreationMethod({
  connectRef,
  disabled,
  onConnect,
}: {
  connectRef: React.Ref<HTMLElement>;
  disabled: boolean;
  onConnect: () => void;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      <ButtonRow className="notion-setting-primary">
        <Button
          disabled={disabled}
          onClick={onConnect}
          ref={connectRef}
          type="button"
          variant="primary"
        >
          {t("settings.notion.connectExistingDatabase")}
        </Button>
      </ButtonRow>
      <Hint>{t("settings.notion.duplicateTemplateInstructions")}</Hint>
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
  const details = notionDestinationDetails(
    label,
    current.sourceName,
    current.parentLabel
  );
  return (
    <div className="notion-destination-current">
      <span className="notion-row-icon">
        <Icon aria-hidden="true" name="table" size={16} />
      </span>
      <span className="notion-destination-text">
        <a
          className="notion-destination-link"
          href={notionDatabaseUrl(current)}
          rel="noopener noreferrer"
          target="_blank"
        >
          <TruncatedText className="notion-destination-name" text={label} />
        </a>
        {details ? (
          <TruncatedText
            className="notion-destination-details"
            text={details}
          />
        ) : null}
      </span>
      <div className="notion-destination-actions">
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
      </div>
    </div>
  );
}
