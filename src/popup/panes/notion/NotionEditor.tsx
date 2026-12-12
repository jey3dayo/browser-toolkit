import { Button } from "@/components/shared/Button";
import { Form } from "@/components/shared/Form";
import { Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PaneSurface } from "@/popup/panes";
import type { NotionCreatePageInput, NotionError } from "@/schemas/notion";
import { NotionPropertyFields } from "./NotionPropertyFields";
import type { AdditionalFieldProps } from "./NotionPropertyInputs";
import { type DestinationState, NotionRecovery } from "./NotionRecovery";
import type { EditingClip } from "./useNotionClip";

function notionPreviewMessages(
  draft: EditingClip["draft"]
): Map<string, string> {
  const messages = new Map<string, string>();
  const values = new Map(
    draft.input.values.map(({ propertyId, value }) => [propertyId, value])
  );
  const fileIds = new Set(
    draft.schema.properties
      .filter(({ type }) => type === "files")
      .map(({ id }) => id)
  );
  for (const [id, missing] of draft.missing) {
    const value = values.get(id);
    if (
      missing !== "unset" &&
      !fileIds.has(id) &&
      (value === undefined ||
        value === "" ||
        (Array.isArray(value) && value.length === 0))
    ) {
      messages.set(id, t(`notionPane.missingField.${missing}`));
    }
  }
  for (const [id, { kind }] of draft.review) {
    messages.set(
      id,
      t(
        kind === "column"
          ? "notionPane.fieldReview.column"
          : "notionPane.fieldReview.choice"
      )
    );
  }
  return messages;
}

function NotionUnavailableFields({
  draft,
}: {
  draft: EditingClip["draft"];
}): React.JSX.Element {
  const unavailable = [...draft.review].filter(
    ([id]) => !draft.schema.properties.some((property) => property.id === id)
  );
  return (
    <>
      {unavailable.map(([id, { name }]) => (
        <Hint key={id} role="status">
          {name
            ? `${name} · ${t("notionPane.fieldReview.column")}`
            : t("notionPane.fieldReview.unavailable")}
        </Hint>
      ))}
    </>
  );
}

function NotionEditorStatus({
  busy,
  dirty,
  saving,
  surface,
}: {
  busy: EditingClip["busy"];
  dirty: boolean;
  saving: boolean;
  surface: PaneSurface;
}): React.JSX.Element {
  return (
    <div className="notion-editor-status">
      <ProgressStatus
        label={
          busy
            ? t(
                busy.kind === "save"
                  ? "notionPane.saving"
                  : "notionPane.loading"
              )
            : undefined
        }
        standalone
        startedAt={busy?.startedAt}
      />
      {surface === "popup" && (saving || dirty) ? (
        <Hint className="notion-close-note">
          {t(
            saving
              ? "notionPane.savingWhenClosed"
              : "notionPane.draftWhenClosed"
          )}
        </Hint>
      ) : null}
    </div>
  );
}

export function NotionEditor({
  active,
  blocked,
  clipAction,
  destinationState,
  dirty,
  error,
  headingId,
  changeInput,
  contentReasonId,
  createOption,
  manageForms,
  openTokenSettings,
  retry,
  retryLabel,
  saveButton,
  submit,
  surface,
  titleRef,
}: {
  active: EditingClip;
  blocked: boolean;
  clipAction: React.ReactNode;
  destinationState: DestinationState;
  dirty: boolean;
  error?: NotionError;
  headingId: string;
  changeInput: (input: NotionCreatePageInput) => void;
  contentReasonId?: string;
  createOption: NonNullable<AdditionalFieldProps["onCreateOption"]>;
  manageForms: () => void;
  openTokenSettings: () => void;
  retry?: () => void;
  retryLabel?: string;
  saveButton: React.RefObject<HTMLElement | null>;
  submit: () => void;
  surface: PaneSurface;
  titleRef: React.Ref<HTMLInputElement>;
}): React.JSX.Element {
  const { busy, draft } = active;
  const saving = busy?.kind === "save";
  const conflict = active.error?.kind === "conflict";
  const recovery =
    error && !busy ? (
      <NotionRecovery
        error={active.rejection ?? error}
        id={conflict ? `${headingId}-conflict` : undefined}
        manageForms={manageForms}
        openTokenSettings={openTokenSettings}
        retry={retry}
        retryLabel={retryLabel}
      />
    ) : null;

  return (
    <Stack className="notion-clip-editor">
      {draft.tab.hint ? (
        <Hint>{t(`notionPane.tab.${draft.tab.hint}`)}</Hint>
      ) : null}
      <Form
        aria-labelledby={headingId}
        className="notion-editor notion-editor-inputs"
        noValidate
        onFormSubmit={submit}
        variant="stack"
      >
        <div className="notion-fields-card">
          <NotionPropertyFields
            assignedIds={
              new Set(
                [
                  ...(draft.form.fieldSources ?? []),
                  ...draft.form.defaults,
                ].map(({ propertyId }) => propertyId)
              )
            }
            cover={draft.form.coverSource}
            coverMissing={draft.coverMissing}
            messages={notionPreviewMessages(draft)}
            missing={draft.missing}
            properties={draft.schema.properties}
            reviewIds={new Set(draft.review.keys())}
            urlPropertyId={draft.form.urlPropertyId}
            disabled={Boolean(busy)}
            errors={active.fields}
            fieldSettings={draft.form.fieldSettings}
            formId={draft.form.id}
            input={draft.input}
            onChange={changeInput}
            onCreateOption={createOption}
            required
            titleRef={titleRef}
          />
        </div>
        <NotionUnavailableFields draft={draft} />
        {clipAction}
        {conflict ? recovery : null}
        <div className="notion-editor-footer">
          <NotionEditorStatus
            busy={busy}
            dirty={dirty}
            saving={saving}
            surface={surface}
          />
          <Button
            aria-disabled={Boolean(busy) || blocked}
            aria-describedby={
              contentReasonId ? `${headingId} ${contentReasonId}` : headingId
            }
            className="notion-save-button"
            ref={saveButton}
            type="submit"
            variant="primary"
          >
            {t(saving ? "notionPane.saving" : "common.save")}
          </Button>
        </div>
      </Form>
      {draft.review.size > 0 && !busy ? (
        <Hint id={`${headingId}-review`} role="status" tabIndex={-1}>
          {t("notionPane.reviewProperties")}
        </Hint>
      ) : null}
      {destinationState === "loading" && !busy ? (
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
      {conflict ? null : recovery}
    </Stack>
  );
}
