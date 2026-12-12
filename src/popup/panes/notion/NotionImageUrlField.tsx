import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { is } from "valibot";
import type { IconName } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Input } from "@/components/shared/Input";
import { Hint } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import { NotionFieldLabel } from "@/popup/panes/notion/NotionFieldLabel";
import {
  NOTION_TEXT_LIMIT,
  NotionExternalFileUrlSchema,
} from "@/schemas/notion";

type ImageFieldKind = "cover" | "files";
export type NotionImageMissing = "absent" | "unavailable" | "unset";

type NotionImageUrlFieldProps = {
  disabled?: boolean;
  error?: string;
  icon?: IconName;
  id: string;
  kind: ImageFieldKind;
  label: string;
  missing?: NotionImageMissing;
  onChange: (value: string) => void;
  required?: boolean;
  supplement?: React.ReactNode;
  value: string;
};

type ImageOutcome = { kind: "failed" | "loaded"; url: string };

const THUMB_WIDTH = 64;
const THUMB_HEIGHT = 48;

const MISSING_REASONS = {
  cover: {
    absent: "notionPane.coverFallback",
    unavailable: "notionPane.coverUnavailable",
    unset: "notionPane.coverOmitted",
  },
  files: {
    absent: "notionPane.imageUrl.absent",
    unavailable: "notionPane.imageUrl.unavailable",
    unset: "notionPane.imageUrl.omitted",
  },
} satisfies Record<ImageFieldKind, Record<NotionImageMissing, TranslationKey>>;

function thumbnailSource(value: string): string | undefined {
  return is(NotionExternalFileUrlSchema, value) ? value : undefined;
}

function filePreviewName(value: string): string {
  if (!URL.canParse(value)) {
    return "";
  }
  const { hostname, pathname } = new URL(value);
  const name = pathname.split("/").at(-1);
  if (!name) {
    return hostname;
  }
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

function useImageFieldFocus(editing: boolean) {
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const target = useRef<"input" | "trigger" | null>(null);
  useEffect(() => {
    const next = target.current === "input" ? input : trigger;
    if (target.current) {
      next.current?.focus();
    }
    target.current = null;
  }, [editing]);
  return { input, target, trigger };
}

function closeOnEscape(close: () => void) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
}

function previewFallback(
  kind: ImageFieldKind,
  value: string,
  source: string | undefined,
  failed: boolean,
  missing: NotionImageMissing
): { reason: string; text: string } | undefined {
  if (value.trim() === "") {
    return {
      reason: t(MISSING_REASONS[kind][missing]),
      text:
        missing === "unavailable"
          ? t("notionPane.imageUrl.unavailableLabel")
          : t(
              kind === "cover"
                ? "notionPane.coverNone"
                : "notionPane.imageUrl.none"
            ),
    };
  }
  if (source && !failed) {
    return undefined;
  }
  return {
    reason: t(
      source
        ? "notionPane.imageUrl.loadFailed"
        : "notionPane.imageUrl.unsupported"
    ),
    text: t("notionPane.imageUrl.unreadable"),
  };
}

function useImageEvents(onFail: () => void, onLoad: () => void) {
  return useCallback(
    (node: HTMLImageElement | null) => {
      if (!node) {
        return;
      }
      if (node.complete) {
        if (node.naturalWidth > 0) {
          onLoad();
        } else {
          onFail();
        }
      }
      node.addEventListener("error", onFail, { once: true });
      node.addEventListener("load", onLoad, { once: true });
      return () => {
        node.removeEventListener("error", onFail);
        node.removeEventListener("load", onLoad);
      };
    },
    [onFail, onLoad]
  );
}

function keepFocus(event: MouseEvent<HTMLElement>) {
  event.preventDefault();
}

function imageFieldButtonNames(kind: ImageFieldKind, name: string) {
  if (kind === "files" && name === t("notionPane.cover")) {
    return {
      change: t("notionPane.imageUrl.changeFileNamedCover", { name }),
      done: t("notionPane.imageUrl.doneFileNamedCover", { name }),
    };
  }
  return {
    change: t("notionPane.imageUrl.change", { name }),
    done: t("notionPane.imageUrl.doneFor", { name }),
  };
}

function ImageUrlPreview({
  disabled,
  fallback,
  kind,
  loaded,
  onFail,
  onLoad,
  onOpen,
  source,
  value,
}: {
  disabled: boolean | undefined;
  fallback: ReturnType<typeof previewFallback>;
  kind: ImageFieldKind;
  loaded: boolean;
  onFail: () => void;
  onLoad: () => void;
  onOpen: () => void;
  source: string | undefined;
  value: string;
}): React.JSX.Element {
  const watchImage = useImageEvents(onFail, onLoad);
  const thumbnail = (
    <Button
      aria-hidden="true"
      className="notion-image-url-thumb notion-clip-focus-ring"
      data-kind={kind}
      data-state={fallback ? "empty" : "image"}
      disabled={disabled}
      onClick={onOpen}
      onMouseDown={keepFocus}
      tabIndex={-1}
      title={fallback?.reason}
      type="button"
    >
      {fallback ? (
        fallback.text
      ) : (
        <img
          alt=""
          data-loaded={loaded ? "" : undefined}
          height={THUMB_HEIGHT}
          ref={watchImage}
          referrerPolicy="no-referrer"
          src={source}
          width={THUMB_WIDTH}
        />
      )}
    </Button>
  );
  if (kind === "cover") {
    return thumbnail;
  }
  const fileName = fallback ? filePreviewName(value) : "";
  return (
    <div className="notion-file-preview">
      {thumbnail}
      {fileName ? (
        <span className="notion-file-preview-name" title={value}>
          {t("notionPane.imageUrl.noFilePreview", { name: fileName })}
        </span>
      ) : null}
    </div>
  );
}

function imageControlId(id: string, editing: boolean): string {
  return `${id}-${editing ? "input" : "change"}`;
}

export function NotionImageUrlField({
  disabled,
  error,
  icon,
  id,
  kind,
  label,
  missing = "unset",
  onChange,
  required,
  supplement,
  value,
}: NotionImageUrlFieldProps): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const [outcome, setOutcome] = useState<ImageOutcome | null>(null);
  const { input, target, trigger } = useImageFieldFocus(editing);
  const open = useCallback(() => {
    target.current = "input";
    setOutcome(null);
    setEditing(true);
  }, [target]);
  const close = useCallback(() => {
    target.current = "trigger";
    setOutcome(null);
    setEditing(false);
  }, [target]);
  const change = useCallback(
    (next: string) => {
      setOutcome(null);
      onChange(next);
    },
    [onChange]
  );
  const markFailed = useCallback(
    () => setOutcome({ kind: "failed", url: value }),
    [value]
  );
  const markLoaded = useCallback(
    () => setOutcome({ kind: "loaded", url: value }),
    [value]
  );
  const loaded = outcome?.kind === "loaded" && outcome.url === value;
  const failed = outcome?.kind === "failed" && outcome.url === value;
  const onEscape = closeOnEscape(close);

  const errorId = `${id}-error`;
  const reasonId = `${id}-reason`;
  const controlId = imageControlId(id, editing);
  const source = thumbnailSource(value);
  const fallback = previewFallback(kind, value, source, failed, missing);
  const buttonNames = imageFieldButtonNames(kind, label);
  const status =
    fallback?.reason ??
    (loaded
      ? t(
          kind === "cover"
            ? "notionPane.coverImageStatus"
            : "notionPane.imageUrl.loaded"
        )
      : "");
  const described = [status ? reasonId : "", error ? errorId : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <Field
      htmlFor={editing ? controlId : undefined}
      label={<NotionFieldLabel icon={icon} marked={required} name={label} />}
    >
      {editing ? (
        <div className="notion-image-url-edit">
          <div className="notion-image-url-input">
            <Input
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              className="notion-clip-focus-ring"
              disabled={disabled}
              id={controlId}
              maxLength={NOTION_TEXT_LIMIT}
              onKeyDown={onEscape}
              onValueChange={change}
              placeholder={t(
                kind === "cover"
                  ? "notionPane.coverPlaceholder"
                  : "notionPane.imageUrl.placeholder"
              )}
              ref={input}
              required={required}
              type="url"
              value={value}
            />
          </div>
          <Button
            aria-label={buttonNames.done}
            className="notion-clip-focus-ring"
            onClick={close}
            onKeyDown={onEscape}
            size="small"
            type="button"
            variant="outline"
          >
            {t("notionPane.imageUrl.done")}
          </Button>
        </div>
      ) : (
        <div className="notion-image-url">
          <ImageUrlPreview
            disabled={disabled}
            fallback={fallback}
            kind={kind}
            loaded={loaded}
            onFail={markFailed}
            onLoad={markLoaded}
            onOpen={open}
            source={source}
            value={value}
          />
          <Button
            aria-describedby={described || undefined}
            aria-invalid={Boolean(error)}
            aria-label={buttonNames.change}
            className="notion-clip-focus-ring"
            disabled={disabled}
            id={controlId}
            onClick={open}
            ref={trigger}
            size="small"
            type="button"
            variant="outline"
          >
            {t("notionPane.imageUrl.changeLabel")}
          </Button>
          {status ? (
            <span className="mbu-visually-hidden" id={reasonId}>
              {status}
            </span>
          ) : null}
        </div>
      )}
      {supplement}
      {error ? (
        <Hint
          className="hint--danger"
          data-notion-save-target={controlId}
          id={errorId}
          role="alert"
        >
          {error}
        </Hint>
      ) : null}
    </Field>
  );
}
