import { useCallback } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { ButtonRow, PaneCard } from "@/components/shared/Layout";
import { ListItemRow, ListItemRowText } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";
import {
  formDestinationLabel,
  formDestinationSummary,
} from "./destinationLabel";
import { NotionErrorNotice } from "./NotionErrorNotice";
import type { LocalClipState } from "./useNotionClip";
import type { useNotionDestinations } from "./useNotionDestinations";
import {
  type NotionFormComparison,
  useNotionFormComparisons,
} from "./useNotionFormComparisons";

type NotionFormRowProps = {
  comparison?: NotionFormComparison;
  destination: NotionDatabaseOption;
  form: NotionForm;
  onSelect: (form: NotionForm) => void;
  registerRow: (id: string, node: HTMLElement | null) => void;
};

function NotionFormRow({
  comparison,
  destination,
  form,
  onSelect,
  registerRow,
}: NotionFormRowProps): React.JSX.Element {
  const select = useCallback(() => onSelect(form), [form, onSelect]);
  const attach = useCallback(
    (node: HTMLElement | null) => registerRow(form.id, node),
    [form.id, registerRow]
  );
  return (
    <ListItemRow
      className="notion-form-row"
      actions={
        <Button
          aria-label={t("notionPane.chooseForm", {
            name: formDestinationLabel(destination, form, comparison?.text),
          })}
          className="notion-form-select"
          disabled={comparison?.blocked}
          onClick={select}
          ref={attach}
          type="button"
        >
          <Icon aria-hidden="true" name="chevron-right" size={16} />
        </Button>
      }
    >
      <ListItemRowText title={destination.label} />
      <Hint>{formDestinationSummary(destination, form, comparison?.text)}</Hint>
    </ListItemRow>
  );
}

type NotionListProps = {
  runtime: PopupPaneBaseProps["runtime"];
  local: LocalClipState;
  destinations: ReturnType<typeof useNotionDestinations>;
  createForm: () => void;
  manageRef: React.RefObject<HTMLElement | null>;
  manageForms: () => void;
  openTokenSettings: () => void;
  retryLocal: () => void;
} & Pick<NotionFormRowProps, "onSelect" | "registerRow">;

export function NotionFormList({
  local,
  destinations,
  createForm,
  manageRef,
  manageForms,
  openTokenSettings,
  onSelect,
  registerRow,
  retryLocal,
  runtime,
}: NotionListProps): React.JSX.Element {
  const { comparisons, failed } = useNotionFormComparisons(
    runtime,
    local.status === "ready" ? local.forms : null,
    destinations.options
  );
  if (local.status === "loading") {
    return <ProgressStatus label={t("notionPane.loading")} standalone />;
  }
  if (local.status !== "ready") {
    return (
      <PaneCard>
        <NotionErrorNotice error={{ kind: "storage" }} />
        <ButtonRow>
          <Button onClick={retryLocal} type="button" variant="ghost">
            {t("notionPane.retry")}
          </Button>
        </ButtonRow>
      </PaneCard>
    );
  }
  if (!local.token) {
    return (
      <PaneCard>
        <Hint>{t("notionPane.tokenMissing")}</Hint>
        {local.forms.length ? (
          <Hint>{t("notionPane.unresolvedForms")}</Hint>
        ) : null}
        <ButtonRow>
          <Button onClick={openTokenSettings} type="button" variant="primary">
            {t("notionPane.openSettings")}
          </Button>
          {local.forms.length ? (
            <Button
              onClick={manageForms}
              ref={manageRef}
              type="button"
              variant="ghost"
            >
              {t("notionPane.manage")}
            </Button>
          ) : null}
        </ButtonRow>
      </PaneCard>
    );
  }
  const resolved = local.forms.flatMap((form) => {
    const destination = destinations.options?.get(notionDestinationId(form));
    return destination ? [{ destination, form }] : [];
  });
  return (
    <PaneCard>
      {local.forms.length === 0 ? <Hint>{t("notionPane.empty")}</Hint> : null}
      {destinations.loading ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      {resolved.map(({ destination, form }) => (
        <NotionFormRow
          key={form.id}
          comparison={comparisons.get(form.id)}
          destination={destination}
          form={form}
          onSelect={onSelect}
          registerRow={registerRow}
        />
      ))}
      {!destinations.loading && resolved.length < local.forms.length ? (
        <Hint role="status">{t("notionPane.unresolvedForms")}</Hint>
      ) : null}
      <ButtonRow>
        {failed ? (
          <Button onClick={destinations.refresh} type="button" variant="ghost">
            {t("settings.notion.refresh")}
          </Button>
        ) : null}
        <Button
          onClick={createForm}
          type="button"
          variant={local.forms.length ? "ghost" : "primary"}
        >
          {t("notionPane.createForm")}
        </Button>
        <Button
          onClick={manageForms}
          ref={manageRef}
          type="button"
          variant="ghost"
        >
          {t("notionPane.manage")}
        </Button>
      </ButtonRow>
    </PaneCard>
  );
}
