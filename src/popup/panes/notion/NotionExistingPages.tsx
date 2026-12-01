import { useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { ListItemRow } from "@/components/shared/ListItemRow";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { NotionExistingPage, NotionExistingPages } from "@/schemas/notion";

function NotionExistingPageRow({
  onOpen,
  page,
  primary,
}: {
  onOpen: (page: NotionExistingPage) => void;
  page: NotionExistingPage;
  primary: boolean;
}): React.JSX.Element {
  const open = useCallback(() => onOpen(page), [onOpen, page]);
  const title = page.title.trim() || t("notionPane.existing.untitled");
  return (
    <ListItemRow
      actions={
        <Button
          aria-label={
            primary ? undefined : t("notionPane.existing.openNamed", { title })
          }
          onClick={open}
          type="button"
          variant={primary ? "primary" : "ghost"}
        >
          {t(
            primary
              ? "notionPane.existing.open"
              : "notionPane.existing.openOther"
          )}
        </Button>
      }
      meta={page.url}
      title={title}
    />
  );
}

export function NotionExistingPagesNotice({
  blocked,
  found,
  isActive,
  onBack,
  onOpen,
  onSaveNew,
  url,
}: {
  blocked: boolean;
  found: NotionExistingPages;
  isActive: boolean;
  onBack: () => void;
  onOpen: (page: NotionExistingPage) => void;
  onSaveNew: () => void;
  url: string;
}): React.JSX.Element {
  const context = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (isActive) {
      context.current?.focus();
    }
  }, [isActive]);

  return (
    <Stack spacing="small">
      <p className="notion-outcome-context" ref={context} tabIndex={-1}>
        {t("notionPane.existing.found")}
      </p>
      <Hint className="notion-saved-url">
        {t("notionPane.existing.matchedUrl", { url })}
      </Hint>
      <div>
        {found.existing.map((page, index) => (
          <NotionExistingPageRow
            key={page.pageId}
            onOpen={onOpen}
            page={page}
            primary={index === 0}
          />
        ))}
      </div>
      {found.more ? <Hint>{t("notionPane.existing.more")}</Hint> : null}
      <Hint>{t("notionPane.existing.saveNewHint")}</Hint>
      <ButtonRow>
        <Button
          disabled={blocked}
          onClick={onSaveNew}
          type="button"
          variant="ghost"
        >
          {t("notionPane.existing.saveNew")}
        </Button>
        <Button onClick={onBack} type="button" variant="ghost">
          {t("notionPane.existing.backToEdit")}
        </Button>
      </ButtonRow>
    </Stack>
  );
}
