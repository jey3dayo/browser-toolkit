import { useCallback, useEffect, useRef } from "react";
import { is } from "valibot";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ListItemRow } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Tooltip } from "@/components/shared/Tooltip";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import type { EditingClip } from "@/popup/panes/notion/useNotionClip";
import {
  NotionDatabaseUrlSchema,
  type NotionExistingPage,
  type NotionExistingPages,
} from "@/schemas/notion";

const POPUP_SELECTOR =
  '[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]';

function useEscapeToBack(isActive: boolean, onBack: () => void) {
  useEffect(() => {
    if (!isActive) {
      return;
    }
    const listener = (event: KeyboardEvent) => {
      const { target } = event;
      const inPopup =
        target instanceof window.Element &&
        target.closest(POPUP_SELECTOR) !== null;
      if (event.key === "Escape" && !event.defaultPrevented && !inPopup) {
        onBack();
      }
    };
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [isActive, onBack]);
}

function NotionExistingError({
  error,
  openTokenSettings,
}: {
  error: NonNullable<EditingClip["error"]>;
  openTokenSettings: () => void;
}): React.JSX.Element {
  if (error.kind === "unknown-outcome") {
    return (
      <p className="notion-error-message" role="alert">
        {t("notionPane.existing.unknownOutcome")}
      </p>
    );
  }
  return (
    <Stack spacing="small">
      <NotionErrorNotice error={error} />
      {error.kind === "update-forbidden" ? (
        <div>
          <Button
            onClick={openTokenSettings}
            size="small"
            type="button"
            variant="outline"
          >
            {t("notionPane.openSettings")}
          </Button>
        </div>
      ) : null}
    </Stack>
  );
}

function NotionExistingDestinationLink({
  destinationUrl,
  onOpenDestination,
}: {
  destinationUrl: string | undefined;
  onOpenDestination: (url: string) => void;
}): React.JSX.Element | null {
  const url = is(NotionDatabaseUrlSchema, destinationUrl)
    ? destinationUrl
    : undefined;
  const open = useCallback(() => {
    if (url) {
      onOpenDestination(url);
    }
  }, [onOpenDestination, url]);
  if (!url) {
    return null;
  }
  return (
    <div>
      <Button
        className="notion-existing-destination-link"
        onClick={open}
        size="small"
        type="button"
        variant="ghost"
      >
        {t("notionPane.existing.openDestination")}
      </Button>
    </div>
  );
}

export function NotionExistingPagesNotice({
  blocked,
  busy,
  destinationUrl,
  error,
  found,
  isActive,
  onBack,
  onOpen,
  onOpenDestination,
  onOverwrite,
  openTokenSettings,
}: {
  blocked: boolean;
  busy: EditingClip["busy"];
  destinationUrl: string | undefined;
  error: EditingClip["error"];
  found: NotionExistingPages;
  isActive: boolean;
  onBack: () => void;
  onOpen: (page: NotionExistingPage) => void;
  onOpenDestination: (url: string) => void;
  onOverwrite: () => void;
  openTokenSettings: () => void;
}): React.JSX.Element | null {
  const context = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (isActive) {
      context.current?.focus();
    }
  }, [isActive]);
  const working = Boolean(busy);
  useEscapeToBack(isActive && !working, onBack);
  const submit = useCallback(() => {
    if (!(working || blocked)) {
      onOverwrite();
    }
  }, [blocked, onOverwrite, working]);
  const [page] = found.existing;
  const open = useCallback(() => {
    if (page) {
      onOpen(page);
    }
  }, [onOpen, page]);
  if (!page) {
    return null;
  }
  const title = page.title.trim() || t("notionPane.existing.untitled");
  const others = found.existing.length > 1 || found.more;

  return (
    <Stack spacing="small">
      <div className="notion-existing-header">
        <p className="notion-outcome-context" ref={context} tabIndex={-1}>
          {t("notionPane.existing.found")}
        </p>
        <Tooltip content={t("notionPane.existing.backToEdit")}>
          <Button
            aria-label={t("notionPane.existing.backToEdit")}
            className="notion-existing-close"
            disabled={working}
            onClick={onBack}
            size="small"
            type="button"
            variant="ghost"
          >
            <Icon aria-hidden="true" name="close" size={14} />
          </Button>
        </Tooltip>
      </div>
      <ListItemRow
        title={
          <span className="notion-existing-title" title={page.url}>
            {title}
          </span>
        }
      />
      {others ? (
        <Hint>
          {t("notionPane.existing.more")}
          {t("notionPane.existing.lastEdited")}
        </Hint>
      ) : null}
      <ButtonRow>
        <Button
          aria-disabled={working || blocked}
          onClick={submit}
          type="button"
          variant="primary"
        >
          {t("notionPane.existing.overwrite")}
        </Button>
        <Button
          disabled={working}
          onClick={open}
          type="button"
          variant="outline"
        >
          {t("notionPane.existing.open")}
        </Button>
      </ButtonRow>
      {others ? (
        <NotionExistingDestinationLink
          destinationUrl={destinationUrl}
          onOpenDestination={onOpenDestination}
        />
      ) : null}
      {busy ? (
        <ProgressStatus
          label={t("notionPane.existing.overwriting")}
          standalone
          startedAt={busy.startedAt}
        />
      ) : null}
      {error && !busy ? (
        <NotionExistingError
          error={error}
          openTokenSettings={openTokenSettings}
        />
      ) : null}
      {blocked && !error && !busy ? (
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
    </Stack>
  );
}
