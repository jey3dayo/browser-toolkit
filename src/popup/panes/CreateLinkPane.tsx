import { Result } from "@praha/byethrow";
import QRCode from "qrcode";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Input } from "@/components/shared/Input";
import {
  ButtonRow,
  OutputPanel,
  PaneCard,
  RowBetween,
  Stack,
} from "@/components/shared/Layout";
import { Select } from "@/components/shared/Select";
import { Textarea } from "@/components/shared/Textarea";
import { Hint, MetaTitle } from "@/components/shared/Typography";
import { i18n, type TranslationKey } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { PopupRuntime } from "@/popup/runtime";
import { persistWithRollback } from "@/popup/utils/persist";
import { copyToClipboard } from "@/utils/clipboard";
import { debugLog } from "@/utils/debug_log";
import { formatErrorLog } from "@/utils/errors";
import {
  coerceLinkFormat,
  formatLink,
  LINK_FORMAT_OPTIONS,
  type LinkFormat,
} from "@/utils/link_format";

export type CreateLinkPaneProps = PopupPaneBaseProps & {
  initialLink?: { title: string; url: string };
  initialFormat?: LinkFormat;
};

type InitialLinkState =
  | { status: "available"; title: string; url: string }
  | { status: "error" | "navigating" | "unavailable" };

type LinkReadStatus = InitialLinkState["status"] | "loading";

const LINK_FORMAT_LABEL_KEYS: Record<LinkFormat, TranslationKey> = {
  bbcode: "linkFormat.bbcode",
  github: "linkFormat.github",
  html: "linkFormat.html",
  markdown: "linkFormat.markdown",
  org: "linkFormat.org",
  text: "linkFormat.text",
  url: "linkFormat.url",
};
const LINK_STATUS_LABEL_KEYS = {
  available: null,
  error: "popup.currentTabReadFailed",
  loading: "popup.currentTabReading",
  navigating: "popup.summaryTarget.loading",
  unavailable: "createLink.tabUnavailable",
} satisfies Record<LinkReadStatus, TranslationKey | null>;

async function resolveInitialLinkState(
  runtime: PopupRuntime,
  initialLink: CreateLinkPaneProps["initialLink"]
): Promise<InitialLinkState> {
  if (initialLink) {
    return {
      status: "available",
      title: initialLink.title,
      url: initialLink.url,
    };
  }

  const activeTab = await runtime
    .getActiveTab()
    .catch((error: unknown) => Result.fail(formatErrorLog("", {}, error)));
  if (Result.isFailure(activeTab)) {
    await debugLog(
      "CreateLinkPane.resolveInitialLinkState",
      "getActiveTab failed",
      { error: activeTab.error },
      "error"
    ).catch(() => {});
    return { status: "error" };
  }
  if (activeTab.value?.pendingUrl) {
    return { status: "navigating" };
  }
  if (!activeTab.value?.url) {
    return { status: "unavailable" };
  }
  return {
    status: "available",
    title: activeTab.value.title ?? "",
    url: activeTab.value.url,
  };
}

async function resolveInitialFormatState(
  runtime: PopupRuntime,
  initialFormat: CreateLinkPaneProps["initialFormat"]
): Promise<LinkFormat | null> {
  if (initialFormat) {
    return initialFormat;
  }

  const stored = await runtime.storageSyncGet(["linkFormat"]);
  if (Result.isFailure(stored)) {
    return null;
  }
  return coerceLinkFormat(stored.value.linkFormat);
}

function CreateLinkFields({
  format,
  onFormatChange,
  onTitleChange,
  onUrlChange,
  title,
  titleInputRef,
  url,
}: {
  format: LinkFormat;
  onFormatChange: (value: string | null) => void;
  onTitleChange: (value: string) => void;
  onUrlChange: (value: string) => void;
  title: string;
  titleInputRef: React.Ref<HTMLInputElement>;
  url: string;
}): React.JSX.Element {
  const { t } = useTranslation(undefined, { i18n });
  const titleInputId = useId();
  const urlInputId = useId();
  const formatLabelId = useId();
  const formatTriggerId = useId();

  return (
    <Stack>
      <Field htmlFor={titleInputId} label={t("createLink.fields.title")}>
        <Input
          data-testid="create-link-title"
          id={titleInputId}
          onValueChange={onTitleChange}
          ref={titleInputRef}
          value={title}
          variant="token"
        />
      </Field>

      <Field htmlFor={urlInputId} label={t("createLink.fields.url")}>
        <Input
          data-testid="create-link-url"
          id={urlInputId}
          onValueChange={onUrlChange}
          value={url}
          variant="token"
        />
      </Field>

      <Field
        htmlFor={formatTriggerId}
        label={t("createLink.fields.format")}
        labelId={formatLabelId}
      >
        <Select
          ariaLabelledBy={formatLabelId}
          onValueChange={onFormatChange}
          options={LINK_FORMAT_OPTIONS.map((option) => ({
            label: t(LINK_FORMAT_LABEL_KEYS[option.value]),
            value: option.value,
          }))}
          triggerId={formatTriggerId}
          triggerTestId="create-link-format"
          value={format}
          variant="token"
        />
      </Field>
    </Stack>
  );
}

export function CreateLinkPane(props: CreateLinkPaneProps): React.JSX.Element {
  const { initialFormat, initialLink, notify, runtime } = props;
  const { t } = useTranslation(undefined, { i18n });
  const [link, setLink] = useState({
    title: initialLink?.title ?? "",
    titleEdited: false,
    url: initialLink?.url ?? "",
    urlEdited: false,
  });
  const [format, setFormat] = useState<LinkFormat>(initialFormat ?? "markdown");
  const [showQr, setShowQr] = useState(false);
  const [linkStatus, setLinkStatus] = useState<LinkReadStatus>(
    initialLink ? "available" : "loading"
  );
  const linkRequest = useRef({ focusAfterRetry: false, id: 0 });
  const formatEdited = useRef(false);
  const retryButtonRef = useRef<HTMLElement>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const { title, url } = link;

  const output = useMemo(
    () => formatLink({ title, url }, format),
    [format, title, url]
  );
  const canCopy = Boolean(output.trim());

  const readLink = useCallback(() => {
    linkRequest.current.id += 1;
    const requestId = linkRequest.current.id;
    resolveInitialLinkState(runtime, initialLink).then(
      (linkState) => {
        if (requestId !== linkRequest.current.id) {
          return;
        }
        if (linkState.status === "available") {
          setLink((current) => {
            const matchesTab =
              !current.urlEdited || current.url.trim() === linkState.url;
            const tabTitle = matchesTab ? linkState.title : "";
            return {
              ...current,
              title: current.titleEdited ? current.title : tabTitle,
              url: current.urlEdited ? current.url : linkState.url,
            };
          });
          linkRequest.current.focusAfterRetry =
            retryButtonRef.current !== null &&
            document.activeElement === retryButtonRef.current;
        }
        setLinkStatus(linkState.status);
      },
      () => {
        if (requestId === linkRequest.current.id) {
          setLinkStatus("error");
        }
      }
    );
  }, [initialLink, runtime]);

  useEffect(() => {
    readLink();
    return () => {
      linkRequest.current.id += 1;
    };
  }, [readLink]);

  useLayoutEffect(() => {
    if (linkStatus === "available" && linkRequest.current.focusAfterRetry) {
      linkRequest.current.focusAfterRetry = false;
      if (document.activeElement === document.body) {
        titleInputRef.current?.focus();
      }
    }
  }, [linkStatus]);

  useEffect(() => {
    let cancelled = false;
    resolveInitialFormatState(runtime, initialFormat)
      .then((nextFormat) => {
        if (!(cancelled || formatEdited.current) && nextFormat) {
          setFormat(nextFormat);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialFormat, runtime]);

  const retryLinkRead = useCallback(() => {
    setLinkStatus("loading");
    readLink();
  }, [readLink]);

  const handleTitleChange = useCallback((value: string) => {
    setLink((current) => ({ ...current, title: value, titleEdited: true }));
  }, []);

  const handleUrlChange = useCallback((value: string) => {
    setLink((current) => ({ ...current, url: value, urlEdited: true }));
  }, []);

  const drawQrCanvas = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (!canvas) {
        return;
      }
      const trimmedUrl = url.trim();
      if (!(showQr && trimmedUrl)) {
        const ctx = canvas.getContext("2d");
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }
      QRCode.toCanvas(canvas, trimmedUrl, { margin: 2, width: 200 }).catch(
        () => {
          notify.error(t("createLink.errors.qrGeneration"));
        }
      );
    },
    [notify, showQr, t, url]
  );

  const handleFormatChange = useCallback(
    async (value: string): Promise<void> => {
      const next = coerceLinkFormat(value);
      if (!next) {
        return;
      }
      formatEdited.current = true;
      const prev = format;
      await persistWithRollback({
        applyNext: () => {
          setFormat(next);
        },
        onFailure: () => {
          notify.error(t("createLink.errors.formatSave"));
        },
        persist: () => runtime.storageSyncSet({ linkFormat: next }),
        rollback: () => {
          setFormat(prev);
        },
      });
    },
    [format, notify, runtime, t]
  );

  const handleToggleQr = useCallback(() => {
    setShowQr((prev) => !prev);
  }, []);

  const copyOutput = useCallback(async (): Promise<void> => {
    const text = output.trim();
    if (!text) {
      notify.error(
        url.trim()
          ? t("createLink.errors.emptyContent")
          : t("createLink.errors.emptyUrl")
      );
      return;
    }

    const result = await copyToClipboard(text);
    if (Result.isSuccess(result)) {
      notify.success(t("createLink.success.copied"));
      return;
    }
    notify.error(
      result.error.type === "unavailable"
        ? t("createLink.errors.clipboardUnavailable")
        : t("createLink.errors.copyFailed")
    );
  }, [notify, output, t, url]);

  const handleCopyClick = useCallback(() => {
    copyOutput().catch(() => {});
  }, [copyOutput]);

  const handleFormatValueChange = useCallback(
    (value: string | null) => {
      if (value === null) {
        return;
      }
      handleFormatChange(value).catch(() => {});
    },
    [handleFormatChange]
  );

  const statusLabel = LINK_STATUS_LABEL_KEYS[linkStatus];
  return (
    <PaneCard>
      {statusLabel && (
        <RowBetween>
          <Hint role="status">{t(statusLabel)}</Hint>
          <Button
            data-testid="create-link-retry"
            disabled={linkStatus === "loading"}
            focusableWhenDisabled
            onClick={retryLinkRead}
            ref={retryButtonRef}
            size="small"
            type="button"
            variant="outline"
          >
            {t("popup.retryTabRead")}
          </Button>
        </RowBetween>
      )}
      <ButtonRow>
        <Button
          data-testid="create-link-qr"
          disabled={!url.trim()}
          onClick={handleToggleQr}
          size="small"
          title={t("createLink.qrCode")}
          type="button"
          variant="ghost"
        >
          <Icon aria-hidden="true" name="qr-code" size={16} />
        </Button>
        <Button
          data-testid="create-link-copy"
          disabled={!canCopy}
          onClick={handleCopyClick}
          type="button"
          variant="primary"
        >
          {t("createLink.copy")}
        </Button>
      </ButtonRow>

      <Hint>{t("createLink.description")}</Hint>

      <CreateLinkFields
        format={format}
        onFormatChange={handleFormatValueChange}
        onTitleChange={handleTitleChange}
        onUrlChange={handleUrlChange}
        title={title}
        titleInputRef={titleInputRef}
        url={url}
      />

      {showQr ? (
        <OutputPanel>
          <MetaTitle>{t("createLink.panels.qrCode")}</MetaTitle>
          <div style={{ display: "flex", justifyContent: "center" }}>
            <canvas ref={drawQrCanvas} />
          </div>
        </OutputPanel>
      ) : null}

      <OutputPanel>
        <RowBetween>
          <MetaTitle>{t("createLink.panels.preview")}</MetaTitle>
        </RowBetween>
        <Textarea
          data-testid="create-link-output"
          readOnly
          size="small"
          value={output}
          variant="summary"
        />
      </OutputPanel>
    </PaneCard>
  );
}
