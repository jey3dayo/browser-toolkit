import { Button } from "@/components/shared/Button";
import { Form } from "@/components/shared/Form";
import { Stack } from "@/components/shared/Layout";
import { ProgressStatus } from "@/components/shared/ProgressStatus";
import { Hint } from "@/components/shared/Typography";
import { t } from "@/i18n";
import type { PaneSurface } from "@/popup/panes";
import type { NotionCreatePageInput, NotionError } from "@/schemas/notion";
import { NotionClipContentNotice } from "./NotionClipContent";
import { NotionPropertyFields } from "./NotionPropertyFields";
import type { AdditionalFieldProps } from "./NotionPropertyInputs";
import { type DestinationState, NotionRecovery } from "./NotionRecovery";
import type { NotionTabInput } from "./notionClipInput";
import type { NotionClipContentView } from "./notionClipPlan";
import type { EditingClip } from "./useNotionClip";

function NotionClipOrigin({
  dirty,
  saving,
  surface,
  tab,
}: {
  dirty: boolean;
  saving: boolean;
  surface: PaneSurface;
  tab: NotionTabInput;
}): React.JSX.Element {
  return (
    <>
      {tab.hint ? <Hint>{t(`notionPane.tab.${tab.hint}`)}</Hint> : null}
      {surface === "options" && tab.url ? (
        <Stack spacing="small" className="notion-tab-source">
          <Hint>{tab.title}</Hint>
          <Hint>{tab.url}</Hint>
        </Stack>
      ) : null}
      {surface === "popup" ? (
        <Hint className="notion-close-note">
          {saving || dirty
            ? t(
                saving
                  ? "notionPane.savingWhenClosed"
                  : "notionPane.draftWhenClosed"
              )
            : null}
        </Hint>
      ) : null}
    </>
  );
}

function notionPreviewMessages(
  draft: EditingClip["draft"]
): Map<string, string> {
  const messages = new Map<string, string>();
  const values = new Map(
    draft.input.values.map(({ propertyId, value }) => [propertyId, value])
  );
  for (const [id, missing] of draft.missing) {
    const value = values.get(id);
    if (
      value === undefined ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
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

function SaveButtonLabel({
  destination,
  saving,
}: {
  destination?: string;
  saving: boolean;
}): React.JSX.Element {
  if (saving) {
    return <>{t("notionPane.saving")}</>;
  }
  if (!destination) {
    return <>{t("common.save")}</>;
  }
  return (
    <>
      <span className="notion-save-name">{destination}</span>
      <span>{t("notionPane.saveToSuffix")}</span>
    </>
  );
}

export function NotionEditor({
  active,
  blocked,
  changed,
  content,
  destinationState,
  dirty,
  error,
  headingId,
  changeInput,
  createOption,
  manageForms,
  openTokenSettings,
  retry,
  saveButton,
  saveDestination,
  submit,
  surface,
  titleRef,
}: {
  active: EditingClip;
  blocked: boolean;
  changed: boolean;
  content: NotionClipContentView;
  destinationState: DestinationState;
  dirty: boolean;
  error?: NotionError;
  headingId: string;
  changeInput: (input: NotionCreatePageInput) => void;
  createOption: NonNullable<AdditionalFieldProps["onCreateOption"]>;
  manageForms: () => void;
  openTokenSettings: () => void;
  retry?: () => void;
  saveButton: React.RefObject<HTMLElement | null>;
  saveDestination?: string;
  submit: () => void;
  surface: PaneSurface;
  titleRef: React.Ref<HTMLInputElement>;
}): React.JSX.Element {
  const { busy, draft } = active;
  const saving = busy?.kind === "save";

  return (
    <Stack className="notion-clip-editor">
      <NotionClipOrigin
        dirty={dirty}
        saving={saving}
        surface={surface}
        tab={draft.tab}
      />
      <Form
        aria-labelledby={headingId}
        className="notion-editor notion-editor-inputs"
        noValidate
        onFormSubmit={submit}
        variant="stack"
      >
        <NotionPropertyFields
          assignedIds={
            new Set(
              [...(draft.form.fieldSources ?? []), ...draft.form.defaults].map(
                ({ propertyId }) => propertyId
              )
            )
          }
          cover={draft.form.coverSource}
          coverMissing={draft.coverMissing}
          messages={notionPreviewMessages(draft)}
          properties={draft.schema.properties}
          reviewIds={new Set(draft.review.keys())}
          urlPropertyId={draft.form.urlPropertyId}
          disabled={Boolean(busy)}
          errors={active.fields}
          fieldSettings={draft.form.fieldSettings}
          input={draft.input}
          onChange={changeInput}
          onCreateOption={createOption}
          required
          titleRef={titleRef}
        />
        <NotionClipContentNotice content={content} />
        <NotionUnavailableFields draft={draft} />
        <div className="notion-editor-footer">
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
          </div>
          <Button
            aria-disabled={Boolean(busy) || blocked}
            aria-label={
              saveDestination && !saving
                ? t("notionPane.saveTo", { name: saveDestination })
                : undefined
            }
            className="notion-save-button"
            ref={saveButton}
            type="submit"
            variant="primary"
          >
            <SaveButtonLabel destination={saveDestination} saving={saving} />
          </Button>
        </div>
      </Form>
      {draft.review.size > 0 && !busy ? (
        <Hint role="status">{t("notionPane.reviewProperties")}</Hint>
      ) : null}
      {destinationState === "loading" && !busy ? (
        <Hint role="status">{t("notionPane.loading")}</Hint>
      ) : null}
      {error && !busy ? (
        <NotionRecovery
          error={error}
          manageForms={manageForms}
          openTokenSettings={openTokenSettings}
          retry={retry}
          retryLabel={changed ? t("notionPane.reloadForm") : undefined}
        />
      ) : null}
    </Stack>
  );
}
