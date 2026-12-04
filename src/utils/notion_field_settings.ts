import type {
  NotionFieldSetting,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";

export function orderNotionProperties<T extends { id: string }>(
  properties: readonly T[],
  fieldSettings: readonly NotionFieldSetting[] = []
): T[] {
  const byId = new Map(properties.map((property) => [property.id, property]));
  const configured = fieldSettings.flatMap(({ propertyId }) => {
    const property = byId.get(propertyId);
    return property ? [property] : [];
  });
  const configuredIds = new Set(configured.map(({ id }) => id));
  return [
    ...configured,
    ...properties.filter(({ id }) => !configuredIds.has(id)),
  ];
}

function isFilledValue(value: NotionPropertyValue["value"]): boolean {
  if (typeof value === "string") {
    return value.trim() !== "";
  }
  return Array.isArray(value) ? value.length > 0 : true;
}

export function isEmptyNotionValue(
  value: NotionPropertyValue["value"]
): boolean {
  return value === "" || (Array.isArray(value) && value.length === 0);
}

export function isUncheckedCheckbox({
  type,
  value,
}: NotionPropertyValue): boolean {
  return type === "checkbox" && value === false;
}

export function missingRequiredPropertyIds(
  properties: readonly NotionProperty[],
  values: readonly NotionPropertyValue[],
  fieldSettings: readonly NotionFieldSetting[] = []
): string[] {
  const byId = new Map(properties.map((property) => [property.id, property]));
  return fieldSettings.flatMap(({ propertyId, required }) => {
    const type = byId.get(propertyId)?.type;
    if (!(required && type) || type === "checkbox" || type === "title") {
      return [];
    }
    const filled = values.some(
      (entry) => entry.propertyId === propertyId && isFilledValue(entry.value)
    );
    return filled ? [] : [propertyId];
  });
}
