import { t } from "@/i18n";
import { discardedAssignments } from "@/popup/panes/notion/notionFormAssignments";
import type {
  NotionCreatePageInput,
  NotionDatabaseDestination,
  NotionError,
  NotionFieldMapping,
  NotionForm,
  NotionImageSource,
  NotionProperty,
} from "@/schemas/notion";
import { notionFieldSources } from "@/schemas/notion";

export function getReloadError(
  stale: boolean,
  error: NotionError | null
): NotionError | null {
  if (stale) {
    return { kind: "stale-form" };
  }
  return error?.kind === "stale-form" || error?.kind === "conflict"
    ? error
    : null;
}

export function retypedFieldSources({
  currentFieldSources,
  fieldSources,
  properties,
  urlPropertyId,
}: {
  currentFieldSources: readonly NotionFieldMapping[];
  fieldSources: readonly NotionFieldMapping[];
  properties: readonly NotionProperty[];
  urlPropertyId: string | undefined;
}): NotionFieldMapping[] {
  const kept = new Set(currentFieldSources.map(({ propertyId }) => propertyId));
  const retyped = new Map<string, NotionFieldMapping>();
  for (const { propertyId, source, type } of fieldSources) {
    const property = properties.find(({ id: rowId }) => rowId === propertyId);
    if (
      property &&
      property.type !== type &&
      propertyId !== urlPropertyId &&
      !kept.has(propertyId) &&
      notionFieldSources(property.type).includes("none")
    ) {
      retyped.set(propertyId, {
        propertyId,
        source:
          source === "at-save" &&
          notionFieldSources(property.type).includes("at-save")
            ? "at-save"
            : "none",
        type: property.type,
      });
    }
  }
  return [...retyped.values()];
}

export function destinationChangeNames({
  coverSource,
  destinationForm,
  detectExistingPages,
  form,
  input,
  knownProperties,
  lostDefaults,
  properties,
  savedFieldSources,
  selectedUrlId,
  selection,
  urlPropertyId,
}: {
  coverSource: NotionImageSource | undefined;
  destinationForm: NotionForm | undefined;
  detectExistingPages: boolean;
  form: NotionForm | undefined;
  input: NotionCreatePageInput;
  knownProperties: ReadonlyMap<string, NotionProperty>;
  lostDefaults: string[];
  properties: NotionProperty[];
  savedFieldSources: readonly NotionFieldMapping[];
  selectedUrlId: string | null | undefined;
  selection: NotionDatabaseDestination | null;
  urlPropertyId: string | undefined;
}) {
  return selection
    ? [
        ...discardedAssignments({
          detectExistingPages: Boolean(
            form && urlPropertyId && detectExistingPages
          ),
          input,
          knownProperties,
          lostDefaults,
          mappedUrl: selectedUrlId || urlPropertyId,
          properties,
          storedDefaults: destinationForm?.defaults ?? [],
          urlPropertyId,
        }),
        ...savedFieldSources
          .map(
            ({ propertyId }) =>
              properties.find(({ id: currentId }) => currentId === propertyId)
                ?.name
          )
          .filter(Boolean),
        ...(form && coverSource ? [t("notionPane.cover")] : []),
      ]
    : [];
}
