import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Fieldset } from "@/components/shared/Fieldset";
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
  const [changing, setChanging] = useState(false);
  const searching = !current || changing;
  const close = useCallback(() => {
    setChanging(false);
    trigger.current?.focus();
  }, []);
  const choose = useCallback(
    (option: NotionDatabaseOption) => {
      restoreFocus.current = !current;
      close();
      onChoose(option);
    },
    [close, current, onChoose]
  );
  const toggleSearch = useCallback(() => {
    if (changing) {
      close();
    } else {
      setChanging(true);
    }
  }, [changing, close]);

  useEffect(() => {
    if (!searching && restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus();
    }
  }, [searching]);

  const labelId = `${id}-label`;
  return (
    <Fieldset aria-labelledby={labelId} className="notion-setting-row">
      <span className="notion-setting-label" id={labelId}>
        {t("settings.notion.destination")}
      </span>
      <div className="notion-setting-control">
        {current ? (
          <CurrentNotionDestination
            changeAction={
              <Button
                aria-controls={searching ? id : undefined}
                aria-expanded={searching}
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
        {searching ? (
          <NotionDestinationSearch
            disabled={disabled || !savedToken}
            id={id}
            onCancel={current ? close : undefined}
            onChoose={choose}
            onOpenTokenSettings={onOpenTokenSettings}
            onRefreshCurrent={onRefreshCurrent}
            runtime={runtime}
            savedToken={savedToken}
            showStaleReason={!current}
          />
        ) : null}
        {notices}
      </div>
    </Fieldset>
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
