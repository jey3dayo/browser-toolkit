import { useCallback } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, PaneCard } from "@/components/shared/Layout";
import { TextOutput } from "@/components/shared/TextOutput";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { NotionCreatedPage } from "@/schemas/notion";

export function NotionSavedPage({
  back,
  backLabel,
  destination,
  headingRef,
  openPage,
  page,
}: {
  back: () => void;
  backLabel: string;
  destination: string;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  openPage: (page: NotionCreatedPage) => void;
  page: NotionCreatedPage;
}): React.JSX.Element {
  const open = useCallback(() => openPage(page), [openPage, page]);
  return (
    <PaneCard>
      <PaneTitle ref={headingRef} tabIndex={-1}>
        {t("notionPane.saved")}
      </PaneTitle>
      <Hint>{t("notionPane.savedDestination", { name: destination })}</Hint>
      <TextOutput>{page.url}</TextOutput>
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
