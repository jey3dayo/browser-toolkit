import { toNotionFormDefaults } from "@/popup/panes/notion/notionPropertyValues";
import type {
  NotionClipAction,
  NotionCreatePageInput,
  NotionDatabaseDestination,
  NotionFieldMapping,
  NotionFieldSetting,
  NotionFormContent,
  NotionFormInput,
  NotionImageSource,
  NotionProperty,
} from "@/schemas/notion";
import { NOTION_FORM_SCHEMA_VERSION } from "@/schemas/notion";

export function buildNotionFormInput({
  clipAction,
  coverSource,
  detectExistingPages,
  editedContent,
  fieldSettings,
  formId,
  input,
  properties,
  savedFieldSources,
  selection,
  urlPropertyId,
}: {
  clipAction: NotionClipAction;
  coverSource: NotionImageSource | undefined;
  detectExistingPages: boolean;
  editedContent: NotionFormContent | undefined;
  fieldSettings: readonly NotionFieldSetting[];
  formId: string;
  input: NotionCreatePageInput;
  properties: NotionProperty[];
  savedFieldSources: NotionFieldMapping[];
  selection: NotionDatabaseDestination;
  urlPropertyId: string | undefined;
}): NotionFormInput {
  const defaults = toNotionFormDefaults(input, properties, urlPropertyId);
  const assignedIds = new Set(
    [...savedFieldSources, ...defaults]
      .filter(({ type }) => type !== "title")
      .map(({ propertyId }) => propertyId)
  );
  const keptFieldSettings = fieldSettings.filter(
    ({ propertyId }) =>
      propertyId !== urlPropertyId && assignedIds.has(propertyId)
  );
  return {
    clipAction,
    ...(editedContent && { content: editedContent }),
    ...(coverSource && { coverSource }),
    ...(keptFieldSettings.length > 0 && {
      fieldSettings: keptFieldSettings,
    }),
    ...(savedFieldSources.length > 0 && {
      fieldSources: savedFieldSources,
    }),
    databaseId: selection.databaseId,
    dataSourceId: selection.dataSourceId,
    defaults,
    defaultUrl: !urlPropertyId && input.url ? input.url : undefined,
    detectExistingPages: Boolean(urlPropertyId && detectExistingPages),
    id: formId,
    schemaVersion: NOTION_FORM_SCHEMA_VERSION,
    urlPropertyId,
  };
}
