import { useCallback, useEffect, useId, useRef } from "react";
import { SortableList } from "@/components/SortableList";
import { Button } from "@/components/shared/Button";
import { ButtonRow, PaneCard, Stack } from "@/components/shared/Layout";
import { ListItemRow, ListItemRowText } from "@/components/shared/ListItemRow";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint, PaneTitle } from "@/components/shared/Typography";
import { t } from "@/i18n";
import {
  destinationDetails,
  displayDestinationLabel,
  formDestinationLabel,
  formsSharingDestination,
} from "@/popup/panes/notion/destinationLabel";
import { NotionErrorNotice } from "@/popup/panes/notion/NotionErrorNotice";
import { NotionFormSummary } from "@/popup/panes/notion/NotionFormSummary";
import { NotionStaleNotice } from "@/popup/panes/notion/NotionStaleNotice";
import type { ListNotice } from "@/popup/panes/notion/notionOptionsView";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type {
  NotionDatabaseOption,
  NotionError,
  NotionForm,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";
import { isNotionRateLimit } from "@/utils/notion_rate_limit";

export function NotionFormsFeedback({
  count,
  hasToken,
  onRetry,
  tokenAvailable,
}: {
  count?: number;
  hasToken: boolean;
  onRetry: () => void;
  tokenAvailable: boolean;
}): React.JSX.Element | null {
  if (count === undefined) {
    return (
      <Stack spacing="small">
        <NotionErrorNotice error={{ kind: "storage" }} />
        <ButtonRow>
          <Button onClick={onRetry} size="small" type="button" variant="ghost">
            {t("notionPane.retry")}
          </Button>
        </ButtonRow>
      </Stack>
    );
  }
  if (!hasToken && tokenAvailable) {
    return <Hint>{t("notionPane.tokenMissing")}</Hint>;
  }
  return hasToken && count === 0 ? (
    <Hint>{t("settings.notion.emptyForms")}</Hint>
  ) : null;
}

export function NotionFormsNotice({
  notice,
}: {
  notice: ListNotice | null;
}): React.JSX.Element | null {
  return notice ? (
    <Hint role="status">{t(`settings.notion.${notice}`)}</Hint>
  ) : null;
}

export function NotionDestinationsNotice({
  error,
  staleSince,
}: {
  error?: NotionError;
  staleSince?: string;
}): React.JSX.Element {
  return (
    <>
      {error && isNotionRateLimit(error) ? (
        <NotionErrorNotice error={error} />
      ) : null}
      {staleSince ? (
        <NotionStaleNotice stale={{ fetchedAt: staleSince }} />
      ) : null}
    </>
  );
}

export function NotionOptionsLoading({
  loading,
  onRetry,
}: {
  loading: boolean;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <PaneCard>
      {loading ? (
        <ProgressStatus label={t("notionPane.loading")} standalone />
      ) : (
        <>
          <NotionErrorNotice error={{ kind: "storage" }} />
          <ButtonRow>
            <Button onClick={onRetry} type="button" variant="ghost">
              {t("notionPane.retry")}
            </Button>
          </ButtonRow>
        </>
      )}
    </PaneCard>
  );
}

export function CreatedNotionForm({
  comparison,
  destination,
  form,
  loading,
  onBack,
  onClip,
}: {
  comparison?: NotionFormComparison;
  destination?: NotionDatabaseOption;
  form: NotionForm;
  loading: boolean;
  onBack: (id: string) => void;
  onClip: (form: NotionForm) => void;
}): React.JSX.Element {
  const heading = useRef<HTMLHeadingElement | null>(null);
  const hintId = useId();
  const clip = useCallback(() => onClip(form), [form, onClip]);
  const back = useCallback(() => onBack(form.id), [form.id, onBack]);
  useEffect(() => {
    heading.current?.focus();
  }, []);

  const details = destinationDetails(destination);
  const checkingDestination = loading || comparison?.loading;
  const canClip = destination && !checkingDestination && !comparison?.blocked;
  return (
    <PaneCard>
      <PaneTitle ref={heading} tabIndex={-1}>
        {destination
          ? t("settings.notion.formCreated", {
              name: displayDestinationLabel(destination.label),
            })
          : t("settings.notion.formCreatedWithoutName")}
      </PaneTitle>
      {details ? <Hint>{details}</Hint> : null}
      {canClip ? null : (
        <Hint role="status">
          {t(
            checkingDestination
              ? "settings.notion.checkingCreatedDestination"
              : "settings.notion.retryCreatedDestination"
          )}
        </Hint>
      )}
      {canClip ? (
        <Hint id={hintId}>{t("settings.notion.tryClipHint")}</Hint>
      ) : null}
      <ButtonRow>
        <Button
          aria-describedby={canClip ? hintId : undefined}
          disabled={!canClip}
          onClick={clip}
          type="button"
          variant="primary"
        >
          {t("settings.notion.clipForm")}
        </Button>
        <Button onClick={back} type="button" variant="ghost">
          {t("notionPane.back")}
        </Button>
      </ButtonRow>
    </PaneCard>
  );
}

export function NotionDeleteConfirmation({
  blocked,
  cancelRef,
  comparison,
  deleting,
  destination,
  error,
  form,
  onCancel,
  onDelete,
}: {
  blocked: boolean;
  cancelRef: React.RefObject<HTMLButtonElement | null>;
  comparison?: NotionFormComparison;
  deleting: boolean;
  destination?: NotionDatabaseOption;
  error: NotionError | null;
  form: NotionForm;
  onCancel: () => void;
  onDelete: () => void;
}): React.JSX.Element {
  return (
    <Stack spacing="small">
      <Hint>
        {t("settings.notion.deleteConfirm", {
          name: formDestinationLabel(destination, form, comparison?.text),
        })}
      </Hint>
      {error ? <NotionErrorNotice error={error} /> : null}
      <ButtonRow>
        <Button
          disabled={deleting || blocked}
          onClick={onDelete}
          size="small"
          type="button"
          variant="danger"
        >
          {t("common.delete")}
        </Button>
        <Button
          disabled={deleting}
          onClick={onCancel}
          ref={cancelRef}
          size="small"
          type="button"
          variant="ghost"
        >
          {t("settings.notion.cancel")}
        </Button>
      </ButtonRow>
    </Stack>
  );
}

type NotionFormRowProps = {
  comparison?: NotionFormComparison;
  activeDeletion: boolean;
  destination?: NotionDatabaseOption;
  form: NotionForm;
  loading: boolean;
  locked: boolean;
  onClip: (form: NotionForm) => void;
  onEdit: (form: NotionForm) => void;
  onRequestDeletion: (form: NotionForm) => void;
  registerRow: (formId: string, button: HTMLElement | null) => void;
  sharesDestination: boolean;
};

function NotionFormRow({
  activeDeletion,
  comparison,
  destination,
  form,
  loading,
  locked,
  onClip,
  onEdit,
  onRequestDeletion,
  registerRow,
  sharesDestination,
}: NotionFormRowProps): React.JSX.Element {
  const detailId = useId();
  const describedBy = sharesDestination ? detailId : undefined;
  const clip = useCallback(() => onClip(form), [form, onClip]);
  const edit = useCallback(() => onEdit(form), [form, onEdit]);
  const requestDeletion = useCallback(
    () => onRequestDeletion(form),
    [form, onRequestDeletion]
  );
  const setButtonRef = useCallback(
    (button: HTMLElement | null) => registerRow(form.id, button),
    [form.id, registerRow]
  );

  const label = formDestinationLabel(destination, form, comparison?.text);
  return (
    <ListItemRow
      actions={
        <>
          <Button
            aria-describedby={describedBy}
            aria-label={t("settings.notion.clipNamedForm", { name: label })}
            disabled={locked || !destination || comparison?.blocked}
            onClick={clip}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("settings.notion.clipForm")}
          </Button>
          <Button
            aria-describedby={describedBy}
            aria-label={t("settings.notion.editForm", { name: label })}
            disabled={locked}
            onClick={edit}
            ref={setButtonRef}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("common.edit")}
          </Button>
          <Button
            aria-describedby={describedBy}
            aria-label={t("settings.notion.deleteForm", { name: label })}
            aria-expanded={activeDeletion}
            className="notion-form-delete"
            disabled={locked || comparison?.blocked}
            onClick={requestDeletion}
            size="small"
            type="button"
            variant="ghost"
          >
            {t("common.delete")}
          </Button>
        </>
      }
    >
      <ListItemRowText
        title={
          destination?.label ||
          t(
            loading ? "notionPane.loading" : "settings.notion.repairDestination"
          )
        }
      />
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

type NotionFormRowsProps = {
  comparisons: ReadonlyMap<string, NotionFormComparison>;
  destinations: ReadonlyMap<string, NotionDatabaseOption> | undefined;
  forms: NotionForm[] | null;
  loading: boolean;
  onReload: () => void;
  onReorder: (forms: NotionForm[]) => void;
  orderError: NotionError | null;
  pendingDeletion: NotionForm | null;
} & Pick<
  NotionFormRowProps,
  "onClip" | "onEdit" | "onRequestDeletion" | "registerRow"
>;

export function NotionFormRows({
  comparisons,
  destinations,
  forms,
  loading,
  onReload,
  onReorder,
  orderError,
  pendingDeletion,
  ...rowActions
}: NotionFormRowsProps): React.JSX.Element {
  const sharing = formsSharingDestination(forms);
  const locked = Boolean(pendingDeletion);
  return (
    <>
      {orderError ? (
        <Stack spacing="small">
          <NotionErrorNotice error={orderError} />
          <ButtonRow>
            <Button
              onClick={onReload}
              size="small"
              type="button"
              variant="outline"
            >
              {t("notionPane.reloadForm")}
            </Button>
          </ButtonRow>
        </Stack>
      ) : null}
      {forms?.length ? (
        <SortableList disabled={locked} items={forms} onReorder={onReorder}>
          {(form) => (
            <NotionFormRow
              activeDeletion={pendingDeletion?.id === form.id}
              comparison={comparisons.get(form.id)}
              destination={destinations?.get(notionDestinationId(form))}
              form={form}
              loading={loading}
              locked={locked}
              sharesDestination={sharing.has(form.id)}
              {...rowActions}
            />
          )}
        </SortableList>
      ) : null}
    </>
  );
}
