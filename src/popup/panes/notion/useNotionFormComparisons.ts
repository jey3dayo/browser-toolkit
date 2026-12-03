import { Result } from "@praha/byethrow";
import { useEffect, useMemo, useState } from "react";
import { t } from "@/i18n";
import {
  formDestinationLabel,
  formMappingSummary,
} from "@/popup/panes/notion/destinationLabel";
import {
  describeFormBlock,
  normalizeFormBlock,
} from "@/popup/panes/notion/notionFormBlocks";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseOption,
  NotionForm,
  NotionProperty,
  NotionPropertyValue,
} from "@/schemas/notion";
import { notionFormContent } from "@/schemas/notion";
import {
  normalizeNotionDestinationText,
  notionDestinationId,
} from "@/utils/notion_destination";

function groupMatchingSummaries(forms: readonly NotionForm[]) {
  const grouped = new Map<string, NotionForm[]>();
  for (const form of forms) {
    const key = JSON.stringify([
      notionDestinationId(form),
      formMappingSummary(form),
    ]);
    const group = grouped.get(key) ?? [];
    group.push(form);
    grouped.set(key, group);
  }
  return [...grouped.values()].filter((group) => group.length > 1);
}

function settingsKey(form: NotionForm): string {
  const values = form.defaults.map(({ propertyId, type, value }) =>
    JSON.stringify([propertyId, type, value])
  );
  const content =
    form.clipAction === "webpage-content" ? notionFormContent(form) : undefined;
  return JSON.stringify([
    form.clipAction,
    content && [
      content.pageContent,
      content.imageSource ?? null,
      (content.blocks ?? []).map(normalizeFormBlock),
    ],
    form.detectExistingPages,
    form.urlPropertyId,
    form.defaultUrl,
    form.coverSource,
    form.fieldSources
      ?.map(({ propertyId, source, type }) =>
        JSON.stringify([propertyId, type, source])
      )
      .sort() ?? [],
    (form.fieldSettings ?? [])
      .filter(({ required }) => required)
      .map(({ propertyId }) => propertyId)
      .sort(),
    values.sort(),
  ]);
}

function valueLabel(
  value: NotionPropertyValue,
  property?: NotionProperty
): string {
  if (typeof value.value === "boolean") {
    return t(value.value ? "notionPane.checkboxOn" : "notionPane.checkboxOff");
  }
  if (
    value.type === "status" ||
    value.type === "select" ||
    value.type === "multi_select"
  ) {
    const options =
      property?.type === value.type && "options" in property
        ? property.options
        : [];
    const ids = Array.isArray(value.value) ? value.value : [value.value];
    return ids
      .map(
        (id) =>
          options.find((option) => option.id === id)?.name ||
          t("settings.notion.unknownChoice")
      )
      .join("、");
  }
  return value.value || t("settings.notion.noInitialValue");
}

function describeMappings(
  form: NotionForm,
  properties: NotionProperty[]
): string {
  const propertyById = new Map(
    properties.map((property) => [property.id, property])
  );
  const urlColumn = form.urlPropertyId
    ? propertyById.get(form.urlPropertyId)
    : undefined;
  const unavailable = t("settings.notion.unavailableProperty");
  const origin = form.urlPropertyId
    ? t("notionPane.originMapping", { name: urlColumn?.name || unavailable })
    : t("notionPane.titleLinkMapping");
  const mappings = form.defaults.map((value) => {
    const property = propertyById.get(value.propertyId);
    const name = property?.name || unavailable;
    const label = valueLabel(value, property);
    const source = form.fieldSources?.find(
      ({ propertyId }) => propertyId === value.propertyId
    )?.source;
    const fallback =
      source === "page-title" ||
      (value.type === "title" && source !== "fixed") ||
      value.propertyId === form.urlPropertyId;
    return t(
      fallback ? "notionPane.fallbackMapping" : "notionPane.fixedMapping",
      { name, value: label }
    );
  });
  for (const { propertyId, source } of form.fieldSources ?? []) {
    mappings.push(
      t("notionPane.sourceMapping", {
        name: propertyById.get(propertyId)?.name || unavailable,
        source: t(`notionPane.source.${source}`),
      })
    );
  }
  for (const { propertyId, required } of form.fieldSettings ?? []) {
    if (required) {
      mappings.push(
        t("notionPane.requiredMapping", {
          name: propertyById.get(propertyId)?.name || unavailable,
        })
      );
    }
  }
  if (form.clipAction === "webpage-content") {
    mappings.push(
      ...(notionFormContent(form).blocks ?? []).map(describeFormBlock)
    );
  }
  if (!form.urlPropertyId && form.defaultUrl) {
    mappings.push(
      t("notionPane.fallbackMapping", {
        name: t("notionPane.url"),
        value: form.defaultUrl,
      })
    );
  }
  return [origin, ...mappings].join(" · ");
}

export type NotionFormComparison = {
  text: string;
  blocked: boolean;
  loading: boolean;
};

export function useNotionFormComparisons(
  runtime: PopupRuntime,
  forms: readonly NotionForm[] | null,
  destinations: ReadonlyMap<string, NotionDatabaseOption> | undefined,
  background = false
) {
  const groups = useMemo(() => groupMatchingSummaries(forms ?? []), [forms]);
  const requests = useMemo(() => {
    const pairs = new Map<string, NotionDatabaseOption>();
    for (const group of groups) {
      const key = notionDestinationId(group[0]);
      const destination = destinations?.get(key);
      if (destination && new Set(group.map(settingsKey)).size > 1) {
        pairs.set(key, destination);
      }
    }
    return pairs;
  }, [destinations, groups]);

  const [loaded, setLoaded] = useState<{
    requests: typeof requests;
    runtime: PopupRuntime;
    schemas: Map<string, NotionProperty[] | null>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    for (const [key, { databaseId, dataSourceId }] of requests) {
      sendNotionRequest(runtime, {
        action: "notionGetDatabaseSchema",
        ...(background && { background }),
        databaseId,
        dataSourceId,
      }).then((result) => {
        if (!active) {
          return;
        }
        const properties =
          Result.isSuccess(result) && notionDestinationId(result.value) === key
            ? result.value.properties
            : null;
        setLoaded((previous) => {
          const schemas = new Map(
            previous?.requests === requests && previous.runtime === runtime
              ? previous.schemas
              : undefined
          );
          schemas.set(key, properties);
          return { requests, runtime, schemas };
        });
      });
    }
    return () => {
      active = false;
    };
  }, [background, requests, runtime]);

  const current =
    loaded?.requests === requests && loaded.runtime === runtime
      ? loaded.schemas
      : undefined;
  const comparisons = new Map<string, NotionFormComparison>();
  for (const group of groups) {
    const pair = notionDestinationId(group[0]);
    const properties = current?.get(pair);
    const loading = requests.has(pair) && properties === undefined;
    for (const [id, comparison] of compareGroup(group, properties, loading)) {
      comparisons.set(id, comparison);
    }
  }
  blockIndistinguishableForms(forms ?? [], destinations, comparisons);
  return {
    comparisons,
    failed: [...comparisons.values()].some(
      ({ blocked, loading }) => blocked && !loading
    ),
  };
}

function blockIndistinguishableForms(
  forms: readonly NotionForm[],
  destinations: ReadonlyMap<string, NotionDatabaseOption> | undefined,
  comparisons: Map<string, NotionFormComparison>
): void {
  const byLabel = new Map<string, Array<{ id: string; pair: string }>>();
  for (const form of forms) {
    const pair = notionDestinationId(form);
    const label = normalizeNotionDestinationText(
      formDestinationLabel(
        destinations?.get(pair),
        form,
        comparisons.get(form.id)?.text
      )
    );
    const group = byLabel.get(label) ?? [];
    group.push({ id: form.id, pair });
    byLabel.set(label, group);
  }

  for (const group of byLabel.values()) {
    if (new Set(group.map(({ pair }) => pair)).size < 2) {
      continue;
    }
    for (const { id } of group) {
      const existing = comparisons.get(id);
      comparisons.set(id, {
        blocked: true,
        loading: existing?.loading ?? false,
        text: [existing?.text, t("notionPane.ambiguousForm")]
          .filter(Boolean)
          .join(" · "),
      });
    }
  }
}

function compareGroup(
  group: NotionForm[],
  properties: NotionProperty[] | null | undefined,
  loading: boolean
) {
  const keys = group.map(settingsKey);
  const differs = new Set(keys).size > 1;
  const details = group.map((form) =>
    differs ? detailsForComparison(properties, form, loading) : ""
  );
  return group.map(({ id }, index) => {
    const ambiguous = details.some(
      (otherDetail, other) =>
        otherDetail === details[index] && keys[other] !== keys[index]
    );
    const sameSettings = keys.some(
      (key, other) => other !== index && key === keys[index]
    );
    const unavailable = ambiguous && Boolean(properties);
    const text = [
      details[index],
      unavailable ? t("notionPane.unavailableMappings") : "",
      sameSettings ? t("notionPane.sameFormResult") : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return [
      id,
      { blocked: differs && (!properties || ambiguous), loading, text },
    ] as const;
  });
}

function detailsForComparison(
  properties: NotionProperty[] | null | undefined,
  form: NotionForm,
  loading: boolean
): string {
  if (properties) {
    return normalizeNotionDestinationText(describeMappings(form, properties));
  }
  return t(
    loading ? "notionPane.loadingMappings" : "notionPane.unavailableMappings"
  );
}
