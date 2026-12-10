import {
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { is } from "valibot";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Input } from "@/components/shared/Input";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionFieldLabel } from "@/popup/panes/notion/NotionFieldLabel";
import {
  NOTION_TEXT_LIMIT,
  NotionExternalFileUrlSchema,
} from "@/schemas/notion";

export type NotionCoverMissing = "absent" | "unavailable";

type NotionCoverFieldProps = {
  disabled?: boolean;
  error?: string;
  id: string;
  missing?: NotionCoverMissing;
  onChange: (value: string) => void;
  value: string;
};

type ImageOutcome = { kind: "failed" | "loaded"; url: string };

const COVER_THUMB_WIDTH = 64;
const COVER_THUMB_HEIGHT = 48;

const MISSING_REASONS = {
  absent: "notionPane.coverFallback",
  unavailable: "notionPane.coverUnavailable",
} as const;

function thumbnailSource(value: string): string | undefined {
  return is(NotionExternalFileUrlSchema, value) ? value : undefined;
}

function useCoverFocus(editing: boolean) {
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

function coverReason(
  value: string,
  failed: boolean,
  missing: NotionCoverMissing | undefined
): string {
  if (value.trim() === "") {
    return t(missing ? MISSING_REASONS[missing] : "notionPane.coverOmitted");
  }
  if (!thumbnailSource(value)) {
    return t("notionPane.coverUnsupported");
  }
  return failed ? t("notionPane.coverLoadFailed") : "";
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

function frameText(value: string, missing: NotionCoverMissing | undefined) {
  if (value.trim() === "") {
    return t(
      missing === "unavailable"
        ? "notionPane.coverUnavailableLabel"
        : "notionPane.coverNone"
    );
  }
  return t("notionPane.coverUnreadable");
}

function keepFocus(event: MouseEvent<HTMLElement>) {
  event.preventDefault();
}

function CoverThumb({
  disabled,
  loaded,
  missing,
  onFail,
  onLoad,
  onOpen,
  reason,
  value,
}: {
  disabled: boolean | undefined;
  loaded: boolean;
  missing: NotionCoverMissing | undefined;
  onFail: () => void;
  onLoad: () => void;
  onOpen: () => void;
  reason: string;
  value: string;
}): React.JSX.Element {
  const source = thumbnailSource(value);
  const watchImage = useImageEvents(onFail, onLoad);
  const showImage = Boolean(source) && !reason;
  return (
    <Button
      aria-hidden="true"
      className="notion-cover-thumb"
      data-state={showImage ? "image" : "empty"}
      disabled={disabled}
      onClick={onOpen}
      onMouseDown={keepFocus}
      tabIndex={-1}
      title={reason || undefined}
      type="button"
    >
      {showImage ? (
        <img
          alt=""
          data-loaded={loaded ? "" : undefined}
          height={COVER_THUMB_HEIGHT}
          ref={watchImage}
          referrerPolicy="no-referrer"
          src={source}
          width={COVER_THUMB_WIDTH}
        />
      ) : (
        frameText(value, missing)
      )}
    </Button>
  );
}

export function NotionCoverField({
  disabled,
  error,
  id,
  missing,
  onChange,
  value,
}: NotionCoverFieldProps): React.JSX.Element {
  const [editing, setEditing] = useState(false);
  const [outcome, setOutcome] = useState<ImageOutcome | null>(null);
  const { input, target, trigger } = useCoverFocus(editing);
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
  const reason = coverReason(value, failed, missing);
  const status = reason || (loaded ? t("notionPane.coverImageStatus") : "");
  const described = [status ? reasonId : "", error ? errorId : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <Field
      htmlFor={editing ? `${id}-input` : undefined}
      label={<NotionFieldLabel icon="image" name={t("notionPane.cover")} />}
    >
      {editing ? (
        <div className="notion-cover-edit">
          <div className="notion-cover-input">
            <Input
              aria-describedby={error ? errorId : undefined}
              aria-invalid={error ? true : undefined}
              disabled={disabled}
              id={`${id}-input`}
              maxLength={NOTION_TEXT_LIMIT}
              onKeyDown={onEscape}
              onValueChange={change}
              placeholder={t("notionPane.coverPlaceholder")}
              ref={input}
              type="url"
              value={value}
            />
          </div>
          <Button
            onClick={close}
            onKeyDown={onEscape}
            size="small"
            type="button"
            variant="outline"
          >
            {t("notionPane.coverDone")}
          </Button>
        </div>
      ) : (
        <div className="notion-cover">
          <CoverThumb
            disabled={disabled}
            loaded={loaded}
            missing={missing}
            onFail={markFailed}
            onLoad={markLoaded}
            onOpen={open}
            reason={reason}
            value={value}
          />
          <Button
            aria-describedby={described || undefined}
            aria-label={t("notionPane.coverChange")}
            disabled={disabled}
            onClick={open}
            ref={trigger}
            size="small"
            type="button"
            variant="outline"
          >
            {t("notionPane.coverChangeLabel")}
          </Button>
          {status ? (
            <span className="mbu-visually-hidden" id={reasonId}>
              {status}
            </span>
          ) : null}
        </div>
      )}
      {error ? (
        <Hint className="hint--danger" id={errorId} role="alert">
          {error}
        </Hint>
      ) : null}
    </Field>
  );
}
