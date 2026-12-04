import { Result } from "@praha/byethrow";
import { is } from "valibot";
import type { NotionArticleMetadata } from "@/popup/notion_article";
import type { PaneSurface } from "@/popup/panes";
import {
  readNotionPropertyInput,
  validateNotionPropertyInput,
} from "@/popup/panes/notion/notionPropertyValues";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { NotionResponse, PopupRuntime } from "@/popup/runtime";
import {
  NOTION_IMAGE_SOURCES,
  NOTION_TEXT_LIMIT,
  type NotionCreatePageInput,
  type NotionDatabaseSchema,
  type NotionFieldSource,
  type NotionForm,
  type NotionImageSource,
  type NotionProperty,
  NotionTitleSchema,
  NotionWebUrlSchema,
  notionFormContent,
} from "@/schemas/notion";
import { isUncheckedCheckbox } from "@/utils/notion_field_settings";

export type NotionTabInput = {
  id?: number;
  loading?: boolean;
  navigating?: boolean;
  reloading?: boolean;
  title?: string;
  url?: string;
  hint?: "fallback" | "readFailed" | "unsupported";
};

export type NotionClipDraft = {
  form: NotionForm;
  schema: NotionDatabaseSchema;
  input: NotionCreatePageInput;
  tab: NotionTabInput;
  review: Map<string, { kind: "column" | "choice"; name?: string }>;
  missing: Map<string, "absent" | "unavailable" | "unset">;
  coverMissing?: "absent" | "unavailable";
  images?: NotionArticleMetadata["images"];
};

function readClipTab(
  runtime: PopupRuntime,
  surface: PaneSurface,
  clipTabId: number | null
) {
  if (clipTabId !== null) {
    return runtime.getTab(clipTabId);
  }
  return surface === "popup"
    ? runtime.getActiveTab({ fallbackToWebTab: false })
    : runtime.getRecentWebTab();
}

export async function readNotionTab(
  runtime: PopupRuntime,
  surface: PaneSurface,
  clipTabId: number | null = null
): Promise<NotionTabInput> {
  try {
    const result = await readClipTab(runtime, surface, clipTabId);
    if (Result.isFailure(result)) {
      return { hint: "readFailed" };
    }
    const { id, url, title, pendingUrl, loading } = result.value ?? {};
    if (pendingUrl && pendingUrl !== url) {
      return { navigating: true };
    }
    if (!is(NotionWebUrlSchema, url)) {
      return { hint: "unsupported" };
    }
    return {
      hint: surface === "options" ? "fallback" : undefined,
      id,
      ...(loading && { loading: true }),
      ...(pendingUrl && { reloading: true }),
      title: title?.trim() || undefined,
      url,
    };
  } catch {
    return { hint: "readFailed" };
  }
}

export async function readNotionClipSchema(
  runtime: PopupRuntime,
  { databaseId, dataSourceId }: NotionForm,
  refresh = false
): Promise<NotionResponse<"notionGetDatabaseSchema">> {
  const result = await sendNotionRequest(runtime, {
    action: "notionGetDatabaseSchema",
    databaseId,
    dataSourceId,
    ...(refresh && { refresh }),
  });
  if (
    Result.isSuccess(result) &&
    (result.value.databaseId !== databaseId ||
      result.value.dataSourceId !== dataSourceId)
  ) {
    return Result.fail({ kind: "invalid-response" });
  }
  return result;
}

function sourcedValue(
  source: NotionFieldSource,
  tab: NotionTabInput,
  metadata: NotionArticleMetadata
): string | undefined {
  switch (source) {
    case "page-title":
      return tab.title;
    case "page-description":
      return metadata.description;
    case "author":
      return metadata.author;
    case "publication-date":
      return metadata.publicationDate;
    case "url":
      return tab.url;
    case "main-image":
    case "author-avatar":
    case "site-icon":
      return metadata.images?.[source];
    default:
      return undefined;
  }
}

const DANGLING_HIGH_SURROGATE = /[\uD800-\uDBFF]$/u;

function fitText(value: string | undefined, singleLine = false): string {
  const text = singleLine ? value?.replace(/[\r\n]+/gu, " ").trim() : value;
  if (!text || text.length <= NOTION_TEXT_LIMIT) {
    return text ?? "";
  }
  return text.slice(0, NOTION_TEXT_LIMIT).replace(DANGLING_HIGH_SURROGATE, "");
}

function reviewRows(
  form: NotionForm,
  schema: NotionDatabaseSchema,
  values: NotionCreatePageInput["values"],
  previous: NotionProperty[] = []
): NotionClipDraft["review"] {
  const { review } = readNotionPropertyInput(
    [...form.defaults, ...values],
    schema.properties,
    form.urlPropertyId
  );
  for (const { propertyId, type } of form.fieldSources ?? []) {
    if (
      !schema.properties.some(
        (property) => property.id === propertyId && property.type === type
      )
    ) {
      review.set(propertyId, "column");
    }
  }
  return new Map(
    [...review].map(([id, kind]) => [
      id,
      {
        kind,
        name:
          schema.properties.find((property) => property.id === id)?.name ??
          previous.find((property) => property.id === id)?.name,
      },
    ])
  );
}

export function notionImageSources(form: NotionForm): NotionImageSource[] {
  const { blocks = [], imageSource } = notionFormContent(form);
  const used = new Set<NotionFieldSource | undefined>([
    form.coverSource,
    imageSource,
    ...blocks.flatMap((block) =>
      block.type === "image" ? [block.source] : []
    ),
    ...(form.fieldSources ?? []).map(({ source }) => source),
  ]);
  return NOTION_IMAGE_SOURCES.filter((source) => used.has(source));
}

export function needsNotionArticleMetadata(form: NotionForm): boolean {
  return Boolean(
    notionImageSources(form).length > 0 ||
      form.fieldSources?.some(
        ({ source }) =>
          source === "page-description" ||
          source === "author" ||
          source === "publication-date"
      )
  );
}

function titleFromUrl(url: string | undefined): string {
  if (!(url && URL.canParse(url))) {
    return "";
  }
  const { origin, pathname } = new URL(url);
  return `${origin}${pathname}`;
}

function readTitle(
  form: NotionForm,
  schema: NotionDatabaseSchema,
  tab: NotionTabInput,
  article: NotionArticleMetadata,
  fallback: string
): string {
  const titleId = schema.properties.find(({ type }) => type === "title")?.id;
  const mapping = form.fieldSources?.find(({ type }) => type === "title");
  if (mapping && mapping.propertyId !== titleId) {
    return "";
  }
  const title = fitText(
    sourcedValue(mapping?.source ?? "page-title", tab, article),
    true
  );
  if (is(NotionTitleSchema, title)) {
    return title;
  }
  if (is(NotionTitleSchema, fallback)) {
    return fallback;
  }
  const urlTitle = fitText(titleFromUrl(tab.url), true);
  return is(NotionTitleSchema, urlTitle) ? urlTitle : "";
}

function missingReason(
  source: NotionFieldSource,
  tab: NotionTabInput,
  metadata: NotionArticleMetadata | undefined
): "absent" | "unavailable" | "unset" {
  if (source === "fixed" || source === "none") {
    return "unset";
  }
  const available =
    source === "page-title" || source === "url"
      ? Boolean(tab.url)
      : metadata !== undefined;
  return available ? "absent" : "unavailable";
}

function readSourcedProperties(
  form: NotionForm,
  tab: NotionTabInput,
  metadata: NotionArticleMetadata | undefined,
  review: NotionClipDraft["review"],
  defaults: NotionCreatePageInput["values"]
) {
  const missing: NotionClipDraft["missing"] = new Map();
  const values = new Map(defaults.map((entry) => [entry.propertyId, entry]));
  for (const { propertyId, source, type } of form.fieldSources ?? []) {
    if (
      type === "title" ||
      source === "at-save" ||
      review.get(propertyId)?.kind === "column"
    ) {
      continue;
    }
    const raw = sourcedValue(source, tab, metadata ?? {});
    if (
      raw &&
      (type === "date" ||
        type === "url" ||
        type === "files" ||
        type === "rich_text")
    ) {
      const value = type === "rich_text" ? fitText(raw) : raw;
      values.set(propertyId, { propertyId, type, value });
    } else if (!values.has(propertyId)) {
      missing.set(propertyId, missingReason(source, tab, metadata));
    }
  }
  return { missing, values: [...values.values()] };
}

export function createNotionClipDraft(
  form: NotionForm,
  schema: NotionDatabaseSchema,
  tab: NotionTabInput,
  metadata?: NotionArticleMetadata
): NotionClipDraft {
  const { input } = readNotionPropertyInput(
    form.defaults,
    schema.properties,
    form.urlPropertyId,
    form.defaultUrl
  );
  const review = reviewRows(form, schema, []);
  const { missing, values } = readSourcedProperties(
    form,
    tab,
    metadata,
    review,
    input.values
  );
  const metadataStatus = metadata === undefined ? "unavailable" : "absent";
  const coverUrl = form.coverSource
    ? metadata?.images?.[form.coverSource]
    : undefined;
  return {
    coverMissing: form.coverSource && !coverUrl ? metadataStatus : undefined,
    form,
    images: metadata?.images,
    input: {
      ...(coverUrl && { coverUrl }),
      title: readTitle(form, schema, tab, metadata ?? {}, input.title),
      url: tab.url ?? input.url,
      values: values.filter((entry) => !isUncheckedCheckbox(entry)),
    },
    missing,
    review,
    schema,
    tab,
  };
}

function idsChosenAtSave(form: NotionForm): Set<string> {
  return new Set(
    (form.fieldSources ?? [])
      .filter(({ source }) => source === "at-save")
      .map(({ propertyId }) => propertyId)
  );
}

function withoutStaleInitialValues(
  values: NotionCreatePageInput["values"],
  form: NotionForm,
  previousInitial: NotionCreatePageInput["values"] | undefined
): NotionCreatePageInput["values"] {
  const chosenAtSave = idsChosenAtSave(form);
  if (!previousInitial || chosenAtSave.size === 0) {
    return values;
  }
  return values.filter(
    (entry) =>
      !(
        chosenAtSave.has(entry.propertyId) &&
        previousInitial.some(
          (initial) =>
            initial.propertyId === entry.propertyId &&
            JSON.stringify(initial.value) === JSON.stringify(entry.value)
        )
      )
  );
}

export function updateNotionClipSchema(
  draft: NotionClipDraft,
  form: NotionForm,
  schema: NotionDatabaseSchema,
  previousInitial?: NotionCreatePageInput["values"]
): NotionClipDraft {
  const { input: kept } = readNotionPropertyInput(
    withoutStaleInitialValues(draft.input.values, form, previousInitial),
    schema.properties,
    form.urlPropertyId
  );
  const input = {
    ...draft.input,
    coverUrl: form.coverSource ? draft.input.coverUrl : undefined,
    values: kept.values,
  };
  const { properties: errors } = validateNotionPropertyInput(
    input,
    schema.properties,
    true
  );
  const review = reviewRows(
    form,
    schema,
    draft.input.values,
    draft.schema.properties
  );
  const title = schema.properties.find(({ type }) => type === "title");
  const previousTitle = draft.schema.properties.find(
    ({ type }) => type === "title"
  );
  if (title && previousTitle && title.id !== previousTitle.id) {
    review.set(title.id, { kind: "column", name: title.name });
  }
  const chosenAtSave = idsChosenAtSave(form);
  return {
    ...draft,
    form,
    input: {
      ...input,
      values: kept.values.filter(({ propertyId }) => !errors.has(propertyId)),
    },
    missing: new Map(
      [...draft.missing].filter(([propertyId]) => !chosenAtSave.has(propertyId))
    ),
    review,
    schema,
  };
}

export function canUseNotionUrlColumn({
  form,
  schema,
}: NotionClipDraft): boolean {
  return (
    !form.urlPropertyId ||
    schema.properties.some(
      (property) =>
        property.id === form.urlPropertyId && property.type === "url"
    )
  );
}
