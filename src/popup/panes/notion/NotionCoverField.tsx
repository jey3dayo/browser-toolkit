import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/shared/Button";
import { Field } from "@/components/shared/Field";
import { Input } from "@/components/shared/Input";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import { NotionFieldLabel } from "@/popup/panes/notion/NotionFieldLabel";
import { NOTION_TEXT_LIMIT } from "@/schemas/notion";

export type NotionCoverMissing = "absent" | "unavailable";

type NotionCoverFieldProps = {
  disabled?: boolean;
  error?: string;
  id: string;
  missing?: NotionCoverMissing;
  onChange: (value: string) => void;
  value: string;
};

const COVER_THUMB_WIDTH = 64;
const COVER_THUMB_HEIGHT = 48;

const MISSING_REASONS = {
  absent: "notionPane.coverFallback",
  unavailable: "notionPane.coverUnavailable",
} as const;

function thumbnailSource(value: string): string | undefined {
  try {
    const { href, protocol } = new URL(value.trim());
    return protocol === "https:" || protocol === "http:" ? href : undefined;
  } catch {
    return undefined;
  }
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

function CoverThumb({
  onFail,
  reason,
  value,
}: {
  onFail: () => void;
  reason: string;
  value: string;
}): React.JSX.Element {
  const source = thumbnailSource(value);
  const watchImage = useCallback(
    (node: HTMLImageElement | null) => {
      node?.addEventListener("error", onFail, { once: true });
      return () => node?.removeEventListener("error", onFail);
    },
    [onFail]
  );
  const showImage = Boolean(source) && !reason;
  return (
    <span
      className="notion-cover-thumb"
      data-state={showImage ? "image" : "empty"}
      title={reason || undefined}
    >
      {showImage ? (
        <img
          alt={t("notionPane.coverImageAlt")}
          height={COVER_THUMB_HEIGHT}
          ref={watchImage}
          referrerPolicy="no-referrer"
          src={source}
          width={COVER_THUMB_WIDTH}
        />
      ) : (
        t(
          value.trim() === ""
            ? "notionPane.coverNone"
            : "notionPane.coverUnreadable"
        )
      )}
    </span>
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
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const { input, target, trigger } = useCoverFocus(editing);
  const open = useCallback(() => {
    target.current = "input";
    setEditing(true);
  }, [target]);
  const close = useCallback(() => {
    target.current = "trigger";
    setEditing(false);
  }, [target]);
  const markFailed = useCallback(() => setFailedUrl(value), [value]);
  const onEscape = closeOnEscape(close);

  const errorId = `${id}-error`;
  const reasonId = `${id}-reason`;
  const reason = coverReason(value, failedUrl === value, missing);
  const described = [reason ? reasonId : "", error ? errorId : ""]
    .filter(Boolean)
    .join(" ");

  return (
    <Field
      htmlFor={editing ? `${id}-input` : undefined}
      label={<NotionFieldLabel icon="image" name={t("notionPane.cover")} />}
    >
      {editing ? (
        <div className="notion-cover-edit">
          <Input
            aria-describedby={error ? errorId : undefined}
            aria-invalid={error ? true : undefined}
            disabled={disabled}
            id={`${id}-input`}
            maxLength={NOTION_TEXT_LIMIT}
            onKeyDown={onEscape}
            onValueChange={onChange}
            placeholder={t("notionPane.coverPlaceholder")}
            ref={input}
            type="url"
            value={value}
          />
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
          <CoverThumb onFail={markFailed} reason={reason} value={value} />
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
          {reason ? (
            <span className="mbu-visually-hidden" id={reasonId}>
              {reason}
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
