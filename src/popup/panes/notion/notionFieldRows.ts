import {
  type NotionFieldMapping,
  type NotionFieldSetting,
  type NotionProperty,
  type NotionPropertyValue,
  notionFieldSources,
} from "@/schemas/notion";
import { orderNotionProperties } from "@/utils/notion_field_settings";

export type FieldAssignment = {
  fieldSettings: NotionFieldSetting[];
  fieldSources: NotionFieldMapping[];
  values: NotionPropertyValue[];
};

export type FieldFlag = "hidden" | "required";

const CARRIED_VALUE_TYPES: readonly NotionProperty["type"][] = [
  "rich_text",
  "url",
  "date",
  "checkbox",
  "number",
  "email",
  "phone_number",
  "files",
];

const RECOMMENDED_TYPES: readonly NotionProperty["type"][] = [
  "status",
  "multi_select",
];

export function isRecommendedProperty({ type }: NotionProperty): boolean {
  return RECOMMENDED_TYPES.includes(type);
}

export function unassignedRecommendedSources({
  fieldSources,
  dismissedIds,
  properties,
  values,
}: {
  fieldSources: readonly NotionFieldMapping[];
  dismissedIds: ReadonlySet<string>;
  properties: readonly NotionProperty[];
  values: readonly NotionPropertyValue[];
}): NotionFieldMapping[] {
  const assigned = new Set([
    ...fieldSources.map(({ propertyId }) => propertyId),
    ...values.map(({ propertyId }) => propertyId),
  ]);
  return properties
    .filter(
      (property) =>
        isRecommendedProperty(property) &&
        !assigned.has(property.id) &&
        !dismissedIds.has(property.id)
    )
    .map(({ id, type }) => ({ propertyId: id, source: "none", type }));
}

export function draggedRowIds(
  before: readonly string[],
  after: readonly string[]
): string[] {
  const without = (ids: readonly string[], skipped: string) =>
    ids.filter((id) => id !== skipped);
  return after.filter((candidate) => {
    const rest = without(before, candidate);
    return without(after, candidate).every((id, index) => id === rest[index]);
  });
}

function settingOf(
  propertyId: string,
  required: boolean,
  hidden: boolean
): NotionFieldSetting {
  return {
    propertyId,
    ...(required && { required: true as const }),
    ...(hidden && { hidden: true as const }),
  };
}

export function splitFieldProperties({
  fieldSettings,
  fieldSources,
  listed = [],
  properties,
  urlPropertyId,
  values,
}: {
  fieldSettings: readonly NotionFieldSetting[];
  fieldSources: readonly NotionFieldMapping[];
  listed?: readonly NotionFieldMapping[];
  properties: readonly NotionProperty[];
  urlPropertyId?: string;
  values: readonly NotionPropertyValue[];
}): { rows: NotionProperty[]; unassigned: NotionProperty[] } {
  const optional = properties.filter(
    ({ id, type }) => type !== "title" && id !== urlPropertyId
  );
  const assignedIds = new Set([
    ...fieldSources.map(({ propertyId }) => propertyId),
    ...listed.map(({ propertyId }) => propertyId),
    ...values.map(({ propertyId }) => propertyId),
  ]);
  const assigned = optional.filter(({ id }) => assignedIds.has(id));
  return {
    rows: orderNotionProperties(assigned, fieldSettings),
    unassigned: optional.filter(({ id }) => !assignedIds.has(id)),
  };
}

export function materializeFieldSettings(
  rowIds: readonly string[],
  fieldSettings: readonly NotionFieldSetting[]
): NotionFieldSetting[] {
  const byId = new Map(
    fieldSettings.map((setting) => [setting.propertyId, setting])
  );
  return rowIds.map((propertyId) => {
    const existing = byId.get(propertyId);
    return settingOf(
      propertyId,
      Boolean(existing?.required),
      Boolean(existing?.hidden)
    );
  });
}

export function sameFieldSettings(
  rows: readonly { id: string }[],
  left: readonly NotionFieldSetting[],
  right: readonly NotionFieldSetting[]
): boolean {
  const normalize = (settings: readonly NotionFieldSetting[]) =>
    JSON.stringify(
      materializeFieldSettings(
        orderNotionProperties(rows, settings).map(({ id }) => id),
        settings
      )
    );
  return normalize(left) === normalize(right);
}

export function setFieldFlag(
  rowIds: readonly string[],
  fieldSettings: readonly NotionFieldSetting[],
  propertyId: string,
  flag: FieldFlag,
  on: boolean
): NotionFieldSetting[] {
  return materializeFieldSettings(rowIds, fieldSettings).map((setting) =>
    setting.propertyId === propertyId
      ? settingOf(
          propertyId,
          flag === "required" ? on : Boolean(setting.required),
          flag === "hidden" ? on : Boolean(setting.hidden)
        )
      : setting
  );
}

export function addFieldAssignment(
  state: FieldAssignment,
  rowIds: readonly string[],
  property: NotionProperty
): FieldAssignment {
  const { id: propertyId, type } = property;
  return {
    fieldSettings: [
      ...materializeFieldSettings(rowIds, state.fieldSettings),
      { propertyId },
    ],
    fieldSources: [
      ...state.fieldSources.filter((entry) => entry.propertyId !== propertyId),
      { propertyId, source: "none", type },
    ],
    values: state.values.filter((entry) => entry.propertyId !== propertyId),
  };
}

export function removeFieldAssignment(
  state: FieldAssignment,
  propertyId: string
): FieldAssignment {
  return {
    fieldSettings: state.fieldSettings.filter(
      (setting) => setting.propertyId !== propertyId
    ),
    fieldSources: state.fieldSources.filter(
      (entry) => entry.propertyId !== propertyId
    ),
    values: state.values.filter((entry) => entry.propertyId !== propertyId),
  };
}

function carriedValue(
  entry: NotionPropertyValue | undefined,
  from: NotionProperty,
  to: NotionProperty,
  source: NotionFieldMapping["source"]
): NotionPropertyValue[] {
  const keepsValue =
    source === "fixed" || (to.type === "rich_text" && source === "page-title");
  if (
    entry &&
    keepsValue &&
    from.type === to.type &&
    CARRIED_VALUE_TYPES.includes(to.type)
  ) {
    return [{ ...entry, propertyId: to.id }];
  }
  if (to.type === "checkbox" && source === "fixed") {
    return [{ propertyId: to.id, type: "checkbox", value: false }];
  }
  return [];
}

export function replaceFieldAssignment(
  state: FieldAssignment,
  rowIds: readonly string[],
  from: NotionProperty,
  to: NotionProperty
): FieldAssignment {
  const previous =
    state.fieldSources.find((entry) => entry.propertyId === from.id)?.source ??
    "fixed";
  const source = notionFieldSources(to.type).includes(previous)
    ? previous
    : "none";
  const fixedEntry = state.values.find(
    ({ propertyId }) => propertyId === from.id
  );
  return {
    fieldSettings: materializeFieldSettings(rowIds, state.fieldSettings).map(
      (setting) =>
        setting.propertyId === from.id
          ? settingOf(
              to.id,
              Boolean(setting.required) && to.type !== "checkbox",
              Boolean(setting.hidden)
            )
          : setting
    ),
    fieldSources: [
      ...state.fieldSources.filter(
        ({ propertyId }) => propertyId !== from.id && propertyId !== to.id
      ),
      { propertyId: to.id, source, type: to.type },
    ],
    values: [
      ...state.values.filter(
        ({ propertyId }) => propertyId !== from.id && propertyId !== to.id
      ),
      ...carriedValue(fixedEntry, from, to, source),
    ],
  };
}

function isEmptyValue(value: NotionPropertyValue["value"]): boolean {
  return value === "" || (Array.isArray(value) && value.length === 0);
}

export function fixedSourcesForEmptyRows(
  rows: readonly Pick<NotionProperty, "id" | "type">[],
  fieldSources: readonly NotionFieldMapping[],
  values: readonly NotionPropertyValue[]
): NotionFieldMapping[] {
  const explicit = new Set(fieldSources.map(({ propertyId }) => propertyId));
  return rows
    .filter(({ id }) => {
      if (explicit.has(id)) {
        return false;
      }
      const entry = values.find(({ propertyId }) => propertyId === id);
      return !entry || isEmptyValue(entry.value);
    })
    .map(({ id, type }) => ({
      propertyId: id,
      source: "fixed" as const,
      type,
    }));
}

export function acceptsCreatedOption(
  rows: readonly { id: string }[],
  fieldSources: readonly NotionFieldMapping[],
  propertyId: string
): boolean {
  if (!rows.some(({ id }) => id === propertyId)) {
    return false;
  }
  const explicit = fieldSources.find(
    (entry) => entry.propertyId === propertyId
  );
  return !explicit || explicit.source === "fixed";
}
