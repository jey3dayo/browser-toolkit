import { useCallback, useId, useMemo, useRef, useState } from "react";
import type { AiErrorKind } from "@/ai/error-kind";
import type { ExtractedEvent, SummarySource } from "@/shared_types";
import { applyTheme } from "@/ui/theme";
import { nextTheme } from "@/ui/themeCycle";
import { persistTheme } from "@/ui/themeStorage";
import { ToastHost } from "@/ui/toast";
import { createNotifications } from "@/ui/toast-manager";
import { OverlayHeader } from "./OverlayApp/OverlayHeader";
import { useOverlayChat } from "./OverlayApp/useOverlayChat";
import { useOverlayPositioning } from "./OverlayApp/useOverlayPositioning";
import { useOverlayTheme } from "./OverlayApp/useOverlayTheme";
import { OverlayChatInput } from "./OverlayChatInput";
import { OverlayBody } from "./OverlayComponents";
import {
  copyTextToClipboard,
  downloadIcsFile,
  openUrlInNewTab,
} from "./overlayActions";
import { overlayClassNames } from "./overlayClassNames";
import {
  canCopyPrimaryFromViewModel,
  canDownloadIcsFromViewModel,
  canOpenCalendarFromViewModel,
  deriveSecondaryText,
  readyEventFromViewModel,
  sourceLabelFromSource,
  statusLabelFromStatus,
} from "./overlayUtils";

export type OverlayViewModel = {
  open: boolean;
  requestId: number;
  requestStartedAt: number;
  status: "loading" | "ready" | "error";
  mode: "text" | "event";
  source: SummarySource;
  title: string;
  primary: string;
  errorKind?: AiErrorKind;
  secondary: string;
  event?: ExtractedEvent;
  calendarUrl?: string;
  ics?: string;
  anchorRect: {
    left: number;
    top: number;
    width: number;
    height: number;
  } | null;
};

type Props = {
  host: HTMLDivElement;
  portalContainer: ShadowRoot;
  viewModel: OverlayViewModel;
  onDismiss: () => void;
};

export function OverlayApp(props: Props): React.JSX.Element | null {
  const { toastManager, notify } = useMemo(() => createNotifications(), []);
  const { viewModel } = props;
  const [theme, setTheme] = useOverlayTheme(props.host, props.portalContainer);
  const [markdownView, setMarkdownView] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const pinPopoverId = useId();
  const themePopoverId = useId();
  const markdownPopoverId = useId();
  const closePopoverId = useId();

  const { pinned, dragging, startDrag, moveDrag, endDrag, togglePinned } =
    useOverlayPositioning({ host: props.host, panelRef, viewModel });

  const {
    chatError,
    chatMessages,
    draft,
    handleChatSend,
    isChatting,
    setDraft,
  } = useOverlayChat(viewModel.primary);

  const onCopyPrimary = useCallback((): void => {
    copyTextToClipboard(notify, viewModel.primary).catch(() => {});
  }, [notify, viewModel.primary]);

  const openCalendar = useCallback((): void => {
    openUrlInNewTab(viewModel.calendarUrl ?? "");
  }, [viewModel.calendarUrl]);

  const downloadIcs = useCallback((): void => {
    downloadIcsFile(notify, viewModel.ics ?? "");
  }, [notify, viewModel.ics]);

  const toggleTheme = useCallback((): void => {
    const next = nextTheme(theme);
    setTheme(next);
    applyTheme(next, props.portalContainer);
    persistTheme(next).catch(() => {});
  }, [theme, setTheme, props.portalContainer]);

  const toggleMarkdownView = useCallback((): void => {
    setMarkdownView((current) => !current);
  }, []);

  if (!viewModel.open) {
    return null;
  }

  const sourceLabel = sourceLabelFromSource(viewModel.source);
  const statusLabel = statusLabelFromStatus(viewModel.status);
  const { selectionText, secondaryText } = deriveSecondaryText(
    viewModel.secondary
  );
  const readyEvent = readyEventFromViewModel(viewModel);
  const canCopyPrimary = canCopyPrimaryFromViewModel(viewModel);
  const canOpenCalendar = canOpenCalendarFromViewModel(viewModel);
  const canDownloadIcs = canDownloadIcsFromViewModel(viewModel);
  const showMarkdownToggle = viewModel.mode === "text";
  const showChat = viewModel.mode === "text" && viewModel.status === "ready";

  return (
    <div className={overlayClassNames.surface}>
      <ToastHost
        placement="surface"
        portalContainer={props.portalContainer}
        toastManager={toastManager}
      />
      <div className={overlayClassNames.panel} ref={panelRef}>
        <OverlayHeader
          closePopoverId={closePopoverId}
          dragging={dragging}
          markdownPopoverId={markdownPopoverId}
          markdownView={markdownView}
          onDismiss={props.onDismiss}
          onPointerCancel={endDrag}
          onPointerDown={startDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onToggleMarkdownView={toggleMarkdownView}
          onTogglePinned={togglePinned}
          onToggleTheme={toggleTheme}
          pinned={pinned}
          pinPopoverId={pinPopoverId}
          showMarkdownToggle={showMarkdownToggle}
          sourceLabel={sourceLabel}
          theme={theme}
          themePopoverId={themePopoverId}
          title={viewModel.title}
        />

        <OverlayBody
          canCopyPrimary={canCopyPrimary}
          canDownloadIcs={canDownloadIcs}
          canOpenCalendar={canOpenCalendar}
          errorKind={viewModel.errorKind}
          markdownView={markdownView}
          mode={viewModel.mode}
          onCopyPrimary={onCopyPrimary}
          onDownloadIcs={downloadIcs}
          onOpenCalendar={openCalendar}
          primary={viewModel.primary}
          readyEvent={readyEvent}
          requestId={viewModel.requestId}
          requestStartedAt={viewModel.requestStartedAt}
          secondaryText={secondaryText}
          selectionText={selectionText}
          status={viewModel.status}
          statusLabel={statusLabel}
        />

        {showChat ? (
          <OverlayChatInput
            chatError={chatError}
            chatMessages={chatMessages}
            draft={draft}
            isChatting={isChatting}
            onDraftChange={setDraft}
            onSend={handleChatSend}
          />
        ) : null}
      </div>
    </div>
  );
}
