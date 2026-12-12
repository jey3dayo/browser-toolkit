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
import type { NotionContentReason } from "@/popup/panes/notion/NotionClipContent";
import {
  NotionErrorNotice,
  NotionRefusal,
} from "@/popup/panes/notion/NotionErrorNotice";
import { NotionRecovery } from "@/popup/panes/notion/NotionRecovery";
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

type ExistingRecovery = {
  manageForms: () => void;
  openTokenSettings: () => void;
  retry?: () => void;
  retryLabel?: string;
};

function NotionExistingError({
  error,
  recovery,
  rejection,
}: {
  error: NonNullable<EditingClip["error"]>;
  recovery: ExistingRecovery;
  rejection: EditingClip["rejection"];
}): React.JSX.Element {
  if (error.kind === "unknown-outcome") {
    return (
      <Stack role="alert" spacing="small">
        <p className="notion-error-message">
          {t("notionPane.existing.unknownOutcome")}
        </p>
        <NotionRefusal error={rejection} />
      </Stack>
    );
  }
  if (error.kind === "update-forbidden") {
    return (
      <Stack spacing="small">
        <NotionErrorNotice error={error} />
        <div>
          <Button
            onClick={recovery.openTokenSettings}
            size="small"
            type="button"
            variant="outline"
          >
            {t("notionPane.openSettings")}
          </Button>
        </div>
      </Stack>
    );
  }
  return <NotionRecovery error={error} {...recovery} />;
}

function NotionExistingDestinationLink({
  destinationUrl,
  disabled,
  onOpenDestination,
}: {
  destinationUrl: string | undefined;
  disabled: boolean;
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
        disabled={disabled}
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

function NotionExistingContentReason({
  reason,
}: {
  reason: NotionContentReason;
}): React.JSX.Element {
  if (reason.failed) {
    return (
      <p className="notion-error-message" role="alert">
        {t(reason.key)}
      </p>
    );
  }
  return <Hint role="status">{t(reason.key)}</Hint>;
}

function NotionExistingActions({
  blocked,
  checkPageFirst,
  onOpen,
  onOverwrite,
  ref,
  working,
}: {
  blocked: boolean;
  checkPageFirst: boolean;
  onOpen: () => void;
  onOverwrite: () => void;
  ref: React.Ref<HTMLElement>;
  working: boolean;
}): React.JSX.Element {
  const focusRing = checkPageFirst ? "notion-clip-focus-ring" : undefined;
  const overwriteButton = (
    <Button
      aria-disabled={working || blocked}
      className={focusRing}
      key="overwrite"
      onClick={onOverwrite}
      type="button"
      variant={checkPageFirst ? "outline" : "primary"}
    >
      {t("notionPane.existing.overwrite")}
    </Button>
  );
  const openButton = (
    <Button
      className={focusRing}
      disabled={working}
      key={checkPageFirst ? "open-first" : "open"}
      onClick={onOpen}
      ref={ref}
      type="button"
      variant={checkPageFirst ? "primary" : "outline"}
    >
      {t("notionPane.existing.open")}
    </Button>
  );
  return (
    <ButtonRow>
      {checkPageFirst
        ? [openButton, overwriteButton]
        : [overwriteButton, openButton]}
    </ButtonRow>
  );
}

export function NotionExistingPagesNotice({
  blocked,
  bodyKept,
  busy,
  contentReason,
  destinationUrl,
  error,
  found,
  isActive,
  onBack,
  onOpen,
  onOpenDestination,
  onOverwrite,
  recovery,
  rejection,
}: {
  blocked: boolean;
  bodyKept: boolean;
  busy: EditingClip["busy"];
  contentReason: NotionContentReason | undefined;
  destinationUrl: string | undefined;
  error: EditingClip["error"];
  found: NotionExistingPages;
  isActive: boolean;
  onBack: () => void;
  onOpen: (page: NotionExistingPage) => void;
  onOpenDestination: (url: string) => void;
  onOverwrite: () => void;
  recovery: ExistingRecovery;
  rejection?: EditingClip["rejection"];
}): React.JSX.Element | null {
  const context = useRef<HTMLParagraphElement>(null);
  const openButtonRef = useRef<HTMLElement>(null);
  const wasActive = useRef(false);
  const working = Boolean(busy);
  const checkPageFirst =
    !working && error?.kind === "unknown-outcome" && !rejection;
  useEffect(() => {
    const justActivated = !wasActive.current;
    wasActive.current = isActive;
    if (isActive && (checkPageFirst || justActivated)) {
      const target = checkPageFirst ? openButtonRef : context;
      target.current?.focus();
    }
  }, [checkPageFirst, isActive]);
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
  const errorNotice =
    error && !busy ? (
      <NotionExistingError
        error={error}
        recovery={recovery}
        rejection={rejection}
      />
    ) : null;

  return (
    <Stack spacing="small">
      <div className="notion-existing-header">
        <p className="notion-outcome-context" ref={context} tabIndex={-1}>
          {t(
            bodyKept
              ? "notionPane.existing.foundBodyKept"
              : "notionPane.existing.found"
          )}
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
          <span
            className="notion-existing-title"
            title={`${title}\n${page.url}`}
          >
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
      {checkPageFirst ? errorNotice : null}
      <NotionExistingActions
        blocked={blocked}
        checkPageFirst={checkPageFirst}
        onOpen={open}
        onOverwrite={submit}
        ref={openButtonRef}
        working={working}
      />
      {others ? (
        <NotionExistingDestinationLink
          destinationUrl={destinationUrl}
          disabled={working}
          onOpenDestination={onOpenDestination}
        />
      ) : null}
      {busy ? (
        <ProgressStatus
          label={t(
            busy.kind === "save"
              ? "notionPane.existing.overwriting"
              : "notionPane.loading"
          )}
          standalone
          startedAt={busy.startedAt}
        />
      ) : null}
      {checkPageFirst ? null : errorNotice}
      {contentReason && !busy ? (
        <NotionExistingContentReason reason={contentReason} />
      ) : null}
      {blocked && !error && !contentReason && !busy ? (
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
    </Stack>
  );
}
