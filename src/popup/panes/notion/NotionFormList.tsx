import { useCallback, useId } from "react";
import { Icon } from "@/components/icon";
import { Button } from "@/components/shared/Button";
import { ButtonRow, PaneCard } from "@/components/shared/Layout";
import { ListItemRow, ListItemRowText } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";
import {
  formDestinationLabel,
  formsSharingDestination,
} from "./destinationLabel";
import { NotionErrorNotice } from "./NotionErrorNotice";
import { NotionFormSummary } from "./NotionFormSummary";
import { NotionRecovery } from "./NotionRecovery";
import type { LocalClipState } from "./useNotionClip";
import type { useNotionDestinations } from "./useNotionDestinations";
import type { NotionFormComparison } from "./useNotionFormComparisons";

type NotionFormRowProps = {
  comparison?: NotionFormComparison;
  destination: NotionDatabaseOption;
  form: NotionForm;
  onSelect: (form: NotionForm) => void;
  registerRow: (id: string, node: HTMLElement | null) => void;
  sharesDestination: boolean;
};

function NotionFormRow({
  comparison,
  destination,
  form,
  onSelect,
  registerRow,
  sharesDestination,
}: NotionFormRowProps): React.JSX.Element {
  const detailId = useId();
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
          aria-describedby={sharesDestination ? detailId : undefined}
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
      <NotionFormSummary
        comparison={comparison?.text}
        destination={destination}
        detailId={detailId}
        form={form}
        sharesDestination={sharesDestination}
      />
    </ListItemRow>
  );
}

type NotionListProps = {
  local: LocalClipState;
  destinations: ReturnType<typeof useNotionDestinations>;
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  comparisonFailed: boolean;
  deciding: boolean;
  headingLevel: 1 | 2;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  createForm: () => void;
  manageRef: React.RefObject<HTMLElement | null>;
  manageForms: () => void;
  openTokenSettings: () => void;
  retryLocal: () => void;
} & Pick<NotionFormRowProps, "onSelect" | "registerRow">;

export function NotionFormList({
  local,
  destinations,
  comparisons,
  comparisonFailed,
  deciding,
  headingLevel,
  headingRef,
  createForm,
  manageRef,
  manageForms,
  openTokenSettings,
  onSelect,
  registerRow,
  retryLocal,
}: NotionListProps): React.JSX.Element {
  const fallbackHeading =
    headingLevel === 1 ? (
      <PaneTitle level={1}>{t("navigation.home")}</PaneTitle>
    ) : null;
  if (local.status === "loading" || deciding) {
    return (
      <>
        {fallbackHeading}
        <ProgressStatus label={t("notionPane.loading")} standalone />
      </>
    );
  }
  if (local.status !== "ready") {
    return (
      <PaneCard>
        {fallbackHeading}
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
        {fallbackHeading}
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
  const sharing = formsSharingDestination(local.forms);
  const resolved = local.forms.flatMap((form) => {
    const destination = destinations.options?.get(notionDestinationId(form));
    return destination ? [{ destination, form }] : [];
  });
  return (
    <PaneCard>
      {local.forms.length === 0 ? (
        <>
          {fallbackHeading}
          <Hint>{t("notionPane.empty")}</Hint>
        </>
      ) : (
        <PaneTitle level={headingLevel} ref={headingRef} tabIndex={-1}>
          {t("notionPane.chooseDestination")}
        </PaneTitle>
      )}
      {destinations.loading ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : null}
      {destinations.error ? (
        <NotionRecovery
          error={destinations.error}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          retry={destinations.refresh}
        />
      ) : null}
      {resolved.map(({ destination, form }) => (
        <NotionFormRow
          key={form.id}
          comparison={comparisons.get(form.id)}
          destination={destination}
          form={form}
          onSelect={onSelect}
          registerRow={registerRow}
          sharesDestination={sharing.has(form.id)}
        />
      ))}
      {!(destinations.loading || destinations.error) &&
      resolved.length < local.forms.length ? (
        <Hint role="status">{t("notionPane.unresolvedForms")}</Hint>
      ) : null}
      <ButtonRow>
        {comparisonFailed ? (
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
