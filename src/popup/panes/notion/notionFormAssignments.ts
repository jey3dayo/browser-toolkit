import { t } from "@/i18n";
import {
  readNotionPropertyInput,
  toNotionFormDefaults,
} from "@/popup/panes/notion/notionPropertyValues";
import type {
  NotionCreatePageInput,
  NotionDatabaseSchema,
  NotionFieldMapping,
  NotionForm,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

function reviewDefaults(
  before: NotionPropertyValue[],
  properties: NotionProperty[],
  knownProperties: ReadonlyMap<string, NotionProperty>
): string[] {
  const byId = new Map(properties.map((property) => [property.id, property]));
  return before.flatMap((entry) => {
    const property = byId.get(entry.propertyId);
    const known = knownProperties.get(entry.propertyId);
    const label = property?.name ?? known?.name;
    if (!property || property.type !== entry.type) {
      return [label ?? t("settings.notion.unavailableProperty")];
    }
    if (
      !("options" in property) ||
      entry.value === "" ||
      typeof entry.value === "boolean"
    ) {
      return [];
    }
    const chosen = Array.isArray(entry.value) ? entry.value : [entry.value];
    const missing = chosen.filter(
      (id) => !property.options.some((option) => option.id === id)
    );
    return missing.map((id) =>
      t("settings.notion.unavailableChoice", {
        field: property.name,
        option:
          known && "options" in known
            ? (known.options.find((option) => option.id === id)?.name ??
              t("settings.notion.unknownChoice"))
            : t("settings.notion.unknownChoice"),
      })
    );
  });
}

function reconcileFieldSources(
  fieldSources: NotionFieldMapping[],
  schema: NotionDatabaseSchema | null,
  knownProperties: ReadonlyMap<string, NotionProperty>,
  urlPropertyId?: string
) {
  if (!schema) {
    return { currentFieldSources: [], lostSources: [] };
  }
  const byId = new Map(
    schema.properties.map((property) => [property.id, property])
  );
  const currentFieldSources: NotionFieldMapping[] = [];
  const lostSources: string[] = [];
  for (const entry of fieldSources) {
    const { propertyId, type } = entry;
    const property = byId.get(propertyId);
    if (propertyId === urlPropertyId) {
      continue;
    }
    if (property?.type === type) {
      currentFieldSources.push(entry);
    } else {
      lostSources.push(
        property?.name ??
          knownProperties.get(propertyId)?.name ??
          t("settings.notion.unavailableProperty")
      );
    }
  }
  return { currentFieldSources, lostSources };
}

export function readFormEditorInput({
  fieldSources,
  form,
  inputDraft,
  knownProperties,
  schema,
  selectedUrlId,
}: {
  fieldSources: NotionFieldMapping[];
  form: NotionForm | undefined;
  inputDraft: NotionCreatePageInput | null;
  knownProperties: ReadonlyMap<string, NotionProperty>;
  schema: NotionDatabaseSchema | null;
  selectedUrlId: string | null | undefined;
}) {
  const properties = schema?.properties ?? [];
  const urlProperties = properties.filter(({ type }) => type === "url");
  const selectedUrlProperty = urlProperties.find(
    ({ id }) => id === selectedUrlId
  );
  const urlPropertyId =
    selectedUrlProperty?.id ??
    (selectedUrlId === undefined && urlProperties.length === 1
      ? urlProperties[0].id
      : undefined);
  const lostUrlColumn = Boolean(selectedUrlId && !selectedUrlProperty);
  const needsUrlColumn =
    lostUrlColumn || (selectedUrlId === undefined && urlProperties.length > 1);
  const urlSelector =
    urlProperties.length > 0 || lostUrlColumn
      ? {
          columns: urlProperties,
          lostUrlColumn,
          value: urlPropertyId ?? (needsUrlColumn ? null : ""),
        }
      : null;
  const defaults = form?.defaults ?? [];
  const { input: storedInput } = readNotionPropertyInput(
    defaults,
    properties,
    form?.urlPropertyId,
    form?.defaultUrl
  );
  const draftEntries = inputDraft?.values;
  const { input: currentDraft } = readNotionPropertyInput(
    draftEntries ?? [],
    properties,
    urlPropertyId
  );
  const lostFixedValues = schema
    ? reviewDefaults(
        [
          ...defaults.filter(
            (entry) =>
              !draftEntries?.some(
                (draft) => draft.propertyId === entry.propertyId
              )
          ),
          ...(draftEntries ?? []),
        ],
        properties,
        knownProperties
      )
    : [];
  const { currentFieldSources, lostSources } = reconcileFieldSources(
    fieldSources,
    schema,
    knownProperties,
    urlPropertyId
  );
  return {
    currentFieldSources,
    input: inputDraft
      ? { ...inputDraft, values: currentDraft.values }
      : storedInput,
    lostDefaults: [...new Set([...lostFixedValues, ...lostSources])],
    needsUrlColumn,
    properties,
    urlPropertyId,
    urlSelector,
  };
}

export function discardedAssignments({
  detectExistingPages,
  input,
  knownProperties,
  lostDefaults,
  mappedUrl,
  properties,
  storedDefaults,
  urlPropertyId,
}: {
  detectExistingPages: boolean;
  input: NotionCreatePageInput;
  knownProperties: ReadonlyMap<string, NotionProperty>;
  lostDefaults: string[];
  mappedUrl?: string;
  properties: NotionProperty[];
  storedDefaults: NotionPropertyValue[];
  urlPropertyId?: string;
}): string[] {
  const title = properties.find(({ type }) => type === "title");
  const defaults = title
    ? toNotionFormDefaults(input, properties, urlPropertyId)
    : storedDefaults;
  const propertyIds = new Set(defaults.map(({ propertyId }) => propertyId));
  if (title) {
    propertyIds.add(title.id);
  }
  if (mappedUrl) {
    propertyIds.add(mappedUrl);
  }

  return [
    ...new Set([
      ...[...propertyIds].map(
        (id) =>
          knownProperties.get(id)?.name ??
          t("settings.notion.unavailableProperty")
      ),
      ...lostDefaults,
      ...(title ? [] : [t("settings.notion.pageTitle")]),
      ...(mappedUrl ? [] : [t("notionPane.url")]),
      ...(detectExistingPages
        ? [t("settings.notion.detectExistingPages")]
        : []),
    ]),
  ];
}
