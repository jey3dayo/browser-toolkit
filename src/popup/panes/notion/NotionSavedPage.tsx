import { useCallback } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, PaneCard } from "@/components/shared/Layout";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { type TranslationKey, t } from "@/i18n";
import type { ClipOverwrite } from "@/popup/panes/notion/notionClipState";
import type { NotionCreatedPage } from "@/schemas/notion";

function savedTitle(
  page: NotionCreatedPage,
  overwritten: ClipOverwrite | undefined
): TranslationKey {
  if (overwritten) {
    switch (overwritten.update) {
      case "none":
        return "notionPane.overwriteNoChanges";
      case "cover":
        return "notionPane.overwrittenCover";
      case "properties":
        return overwritten.bodyKept
          ? "notionPane.overwrittenBodyKept"
          : "notionPane.overwritten";
      default:
        return "notionPane.overwriteUpdateUnknown";
    }
  }
  switch (page.content?.error?.kind) {
    case undefined:
      return "notionPane.saved";
    case "unknown-outcome":
      return "notionPane.content.result.unknownTitle";
    default:
      return "notionPane.content.result.failedTitle";
  }
}

export function NotionSavedPage({
  back,
  backLabel,
  destination,
  headingLevel,
  headingRef,
  openPage,
  overwritten,
  page,
  truncated,
}: {
  back: () => void;
  backLabel: string;
  destination: string;
  headingLevel: 1 | 2;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  openPage: (page: NotionCreatedPage) => void;
  overwritten?: ClipOverwrite;
  page: NotionCreatedPage;
  truncated: boolean;
}): React.JSX.Element {
  const open = useCallback(() => openPage(page), [openPage, page]);
  const { content } = page;
  return (
    <PaneCard>
      <PaneTitle level={headingLevel} ref={headingRef} tabIndex={-1}>
        {t(savedTitle(page, overwritten))}
      </PaneTitle>
      <Hint>{t("notionPane.savedDestination", { name: destination })}</Hint>
      <Hint className="notion-saved-url">{page.url}</Hint>
      {content?.error ? (
        <p className="notion-error-message" role="alert">
          {t(
            content.error.kind === "unknown-outcome"
              ? "notionPane.content.result.unknown"
              : "notionPane.content.result.failed",
            { saved: content.saved, total: content.total }
          )}
        </p>
      ) : null}
      {truncated && !content?.error ? (
        <Hint role="status">{t("notionPane.content.result.truncated")}</Hint>
      ) : null}
      <ButtonRow>
        <Button onClick={open} type="button" variant="primary">
          {t("notionPane.openPage")}
        </Button>
        <Button onClick={back} type="button" variant="ghost">
          {backLabel}
        </Button>
      </ButtonRow>
    </PaneCard>
  );
}
