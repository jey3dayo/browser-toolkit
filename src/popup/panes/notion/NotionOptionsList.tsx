import { useId } from "react";
import { Button } from "@/components/shared/Button";
import { ButtonRow, RowBetween } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint, PaneSubtitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  NotionDeleteConfirmation,
  NotionDestinationsNotice,
  NotionFormRows,
  NotionFormsFeedback,
  NotionFormsNotice,
} from "@/popup/panes/notion/NotionOptionsViews";
import type { ListNotice } from "@/popup/panes/notion/notionOptionsView";
import type { useNotionDeletion } from "@/popup/panes/notion/useNotionDeletion";
import type { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type { useNotionFormOrder } from "@/popup/panes/notion/useNotionFormOrder";
import type { NotionForm } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

type NotionOptionsListProps = {
  cancelDeleteRef: React.RefObject<HTMLButtonElement | null>;
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  deletion: ReturnType<typeof useNotionDeletion>;
  destinations: ReturnType<typeof useNotionDestinations>;
  forms: NotionForm[] | null;
  formsRef: React.RefObject<HTMLElement | null>;
  hasToken: boolean;
  listNotice: ListNotice | null;
  needsDestinationRefresh: boolean;
  newButtonRef: React.RefObject<HTMLButtonElement | null>;
  onClip: React.ComponentProps<typeof NotionFormRows>["onClip"];
  onEdit: React.ComponentProps<typeof NotionFormRows>["onEdit"];
  onNewForm: () => void;
  onReload: React.ComponentProps<typeof NotionFormsFeedback>["onRetry"];
  order: ReturnType<typeof useNotionFormOrder>;
  registerRow: (formId: string, button: HTMLElement | null) => void;
  tokenAvailable: boolean;
};

export function NotionOptionsList({
  cancelDeleteRef,
  comparisons,
  deletion,
  destinations,
  forms,
  formsRef,
  hasToken,
  listNotice,
  needsDestinationRefresh,
  newButtonRef,
  onClip,
  onEdit,
  onNewForm,
  onReload,
  order,
  registerRow,
  tokenAvailable,
}: NotionOptionsListProps): React.JSX.Element {
  const id = useId();
  const { pending: pendingDeletion } = deletion;

  return (
    <section
      aria-labelledby={id}
      className="stack-sm"
      data-testid="notion-forms"
      ref={formsRef}
      tabIndex={-1}
    >
      <RowBetween>
        <PaneSubtitle id={id}>{t("settings.notion.forms")}</PaneSubtitle>
        {forms ? (
          <Button
            aria-disabled={!hasToken}
            disabled={Boolean(pendingDeletion)}
            onClick={onNewForm}
            ref={newButtonRef}
            size="small"
            type="button"
            variant={newFormVariant(forms.length, hasToken)}
          >
            {t(
              forms.length === 0
                ? "settings.notion.firstForm"
                : "notionPane.createForm"
            )}
          </Button>
        ) : null}
      </RowBetween>
      <NotionFormsNotice notice={listNotice} />
      <NotionFormsFeedback
        count={forms?.length}
        hasToken={hasToken}
        onRetry={onReload}
        tokenAvailable={tokenAvailable}
      />
      {destinations.loading ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      <NotionDestinationsNotice
        error={destinations.error}
        staleSince={destinations.staleSince}
      />
      {needsDestinationRefresh ? (
        <ButtonRow>
          <Button
            onClick={destinations.refresh}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("settings.notion.refresh")}
          </Button>
        </ButtonRow>
      ) : null}
      {hasToken && forms?.length ? (
        <Hint>{t("settings.notion.tryClipHint")}</Hint>
      ) : null}
      <NotionFormRows
        comparisons={comparisons}
        destinations={destinations.options}
        forms={forms}
        loading={destinations.loading}
        onClip={onClip}
        onEdit={onEdit}
        onReload={order.reloadForms}
        onReorder={order.reorder}
        onRequestDeletion={deletion.request}
        orderError={order.error}
        pendingDeletion={pendingDeletion}
        registerRow={registerRow}
      />
      {pendingDeletion ? (
        <NotionDeleteConfirmation
          blocked={deletion.blocked}
          comparison={deletion.comparison}
          deleting={deletion.deleting}
          destination={destinations.options?.get(
            notionDestinationId(pendingDeletion)
          )}
          error={deletion.error}
          form={pendingDeletion}
          onCancel={deletion.cancel}
          onDelete={deletion.confirm}
          cancelRef={cancelDeleteRef}
        />
      ) : null}
    </section>
  );
}

function newFormVariant(count: number, hasToken: boolean): "ghost" | "primary" {
  return count === 0 && hasToken ? "primary" : "ghost";
}
