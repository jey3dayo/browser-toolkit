import { Result } from "@praha/byethrow";
import { safeParse } from "valibot";
import type { ActiveTabInfo, PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseSchema,
  type NotionError,
  type NotionForm,
  type NotionRequest,
  NotionRequestSchema,
} from "@/schemas/notion";

export const databaseId = "83e076b0-c28d-43e7-9d5c-ca09aa784a8d";
const dataSourceId = "45f3a1c2-76c0-4b39-9cdb-98da2334757b";
export const nextSourceId = "b01403fe-0cdb-49cf-860f-c244b2382ecf";
const properties: NotionDatabaseSchema["properties"] = [
  { id: "title", name: "Name", type: "title" },
  { id: "source", name: "Original URL", type: "url" },
  { id: "memo", name: "Memo", type: "rich_text" },
  { id: "published", name: "Published", type: "date" },
  {
    id: "status",
    name: "Status",
    options: [{ id: "inbox", name: "Inbox" }],
    type: "status",
  },
  { id: "pinned", name: "Pinned", type: "checkbox" },
  {
    id: "category",
    name: "Category",
    options: [{ id: "news", name: "News" }],
    type: "select",
  },
];
const form: NotionForm = {
  clipAction: "bookmark",
  databaseId,
  dataSourceId,
  defaults: [
    { propertyId: "memo", type: "rich_text", value: "Notes" },
    { propertyId: "pinned", type: "checkbox", value: false },
    { propertyId: "published", type: "date", value: "2026-11-30" },
    { propertyId: "status", type: "status", value: "inbox" },
  ],
  detectExistingPages: false,
  id: "cab599e2-fed0-4506-84fa-9b00ada50792",
  revision: 1,
  schemaVersion: 1,
  urlPropertyId: "source",
};

export const fieldRowsForm: NotionForm = {
  ...form,
  coverSource: "main-image",
  defaults: [
    { propertyId: "memo", type: "rich_text", value: "Notes" },
    { propertyId: "pinned", type: "checkbox", value: true },
    { propertyId: "status", type: "status", value: "inbox" },
  ],
  fieldSettings: [
    { propertyId: "status", required: true },
    { hidden: true, propertyId: "memo" },
    { propertyId: "published" },
    { propertyId: "pinned" },
  ],
  fieldSources: [
    { propertyId: "status", source: "fixed", type: "status" },
    { propertyId: "memo", source: "page-title", type: "rich_text" },
    { propertyId: "published", source: "publication-date", type: "date" },
    { propertyId: "pinned", source: "fixed", type: "checkbox" },
  ],
};

export const LONG_COLUMN_NAME = "記事を読んだあとに書き残しておく感想とメモ";
const tagOptions = ["tech", "design", "research", "later", "archive"].map(
  (name) => ({ id: name, name })
);

export const LONG_TOPIC_NAMES = [
  "あとで時間をかけて読み返す",
  "設計の参考にする資料",
  "チームに共有したい記事",
  "調べものの途中のメモ",
  "来月の勉強会で扱う",
];
const topicOptions = LONG_TOPIC_NAMES.map((name, index) => ({
  id: `topic-${index}`,
  name,
}));

export const closedRowsProperties: NotionDatabaseSchema["properties"] = [
  ...properties,
  { id: "tags", name: "Tags", options: tagOptions, type: "multi_select" },
  { id: "topics", name: "Topics", options: topicOptions, type: "multi_select" },
  { id: "long", name: LONG_COLUMN_NAME, type: "rich_text" },
  { id: "summary", name: "Summary", type: "rich_text" },
];

export const closedRowsForm: NotionForm = {
  ...form,
  defaults: [
    { propertyId: "source", type: "url", value: "https://example.com/" },
    { propertyId: "status", type: "status", value: "inbox" },
    { propertyId: "memo", type: "rich_text", value: "Notes" },
    {
      propertyId: "tags",
      type: "multi_select",
      value: tagOptions.map(({ id }) => id),
    },
    {
      propertyId: "topics",
      type: "multi_select",
      value: topicOptions.map(({ id }) => id),
    },
    {
      propertyId: "long",
      type: "rich_text",
      value: "あとで読み返すときのために、気になった箇所を書き残しておく",
    },
    { propertyId: "pinned", type: "checkbox", value: false },
  ],
  fieldSettings: [
    { propertyId: "status", required: true },
    { hidden: true, propertyId: "memo" },
    { propertyId: "tags" },
    { hidden: true, propertyId: "topics", required: true },
    { hidden: true, propertyId: "long", required: true },
    { propertyId: "category" },
    { propertyId: "summary" },
    { propertyId: "published" },
    { propertyId: "pinned" },
  ],
  fieldSources: [
    { propertyId: "status", source: "fixed", type: "status" },
    { propertyId: "memo", source: "page-title", type: "rich_text" },
    { propertyId: "tags", source: "fixed", type: "multi_select" },
    { propertyId: "topics", source: "fixed", type: "multi_select" },
    { propertyId: "long", source: "fixed", type: "rich_text" },
    { propertyId: "category", source: "fixed", type: "select" },
    { propertyId: "summary", source: "none", type: "rich_text" },
    { propertyId: "published", source: "publication-date", type: "date" },
    { propertyId: "pinned", source: "fixed", type: "checkbox" },
  ],
};

export const openRowsProperties: NotionDatabaseSchema["properties"] = [
  ...closedRowsProperties,
  { id: "note", name: "Note", type: "rich_text" },
];

export const openRowsForm: NotionForm = {
  ...closedRowsForm,
  fieldSettings: [
    ...(closedRowsForm.fieldSettings ?? []),
    { propertyId: "note" },
  ],
  fieldSources: [
    ...(closedRowsForm.fieldSources ?? []),
    { propertyId: "note", source: "page-title", type: "rich_text" },
  ],
};

export const bookmarkBlocksForm: NotionForm = {
  ...form,
  clipAction: "bookmark",
  content: {
    blocks: [
      {
        position: "after",
        source: "fixed",
        type: "image",
        url: "https://images.example.com/a.png",
      },
      { position: "after", text: "出典メモ", type: "paragraph" },
    ],
    pageContent: true,
  },
};

export const contentBlocksForm: NotionForm = {
  ...form,
  clipAction: "webpage-content",
  content: {
    blocks: [
      { position: "before", source: "author-avatar", type: "image" },
      { position: "before", type: "divider" },
      {
        position: "after",
        text: "このページは Browser Toolkit でクリップしました。",
        type: "paragraph",
      },
      { position: "after", source: "url", type: "bookmark" },
    ],
    pageContent: true,
  },
};

export const contentRowsForm: NotionForm = {
  ...contentBlocksForm,
  content: { ...contentBlocksForm.content, pageContent: false },
};

export const fixedChoiceForm: NotionForm = {
  ...form,
  defaults: [
    ...form.defaults,
    { propertyId: "category", type: "select", value: "news" },
  ],
  fieldSettings: [{ propertyId: "category", required: true }],
  fieldSources: [{ propertyId: "category", source: "fixed", type: "select" }],
};

export const contactProperties: NotionDatabaseSchema["properties"] = [
  ...properties,
  { id: "quantity", name: "Quantity", type: "number" },
  { id: "contact", name: "Contact email", type: "email" },
  { id: "phone", name: "Phone", type: "phone_number" },
];

export const contactTypesForm: NotionForm = {
  ...form,
  defaults: [
    { propertyId: "quantity", type: "number", value: "12.5" },
    { propertyId: "contact", type: "email", value: "team@example.test" },
    { propertyId: "phone", type: "phone_number", value: "03-1234-5678" },
  ],
  fieldSettings: [
    { propertyId: "quantity", required: true },
    { propertyId: "contact" },
    { propertyId: "phone" },
  ],
  fieldSources: [
    { propertyId: "quantity", source: "fixed", type: "number" },
    { propertyId: "contact", source: "fixed", type: "email" },
    { propertyId: "phone", source: "fixed", type: "phone_number" },
  ],
};

export const imageSourceProperties: NotionDatabaseSchema["properties"] = [
  ...properties,
  { id: "icon", name: "Icon", type: "files" },
  { id: "avatar", name: "Avatar", type: "files" },
];

export const imageSourcesForm: NotionForm = {
  ...form,
  coverSource: "author-avatar",
  fieldSources: [
    { propertyId: "icon", source: "site-icon", type: "files" },
    { propertyId: "avatar", source: "main-image", type: "files" },
  ],
};

const CREATED_OPTION_ID = "created-option";

const clipsDestination = {
  databaseId,
  dataSourceId,
  label: "Web Clips",
  url: "https://app.notion.com/p/web-clips",
};

type StoryDestination = {
  databaseId: string;
  dataSourceId: string;
  label: string;
  parentLabel?: string;
  sourceName?: string;
  url: string;
};

export const detailedDestination: StoryDestination = {
  ...clipsDestination,
  parentLabel: "Library",
  sourceName: "Archive",
};

const LONG_DESTINATION_NAME =
  "毎週の読書会で共有する記事と感想をまとめた、とても長い名前のデータベース";
const LONG_DESTINATION_SOURCE =
  "読書と学習の記録を年度ごとに分けて管理している共有データソース";

export const longDestination: StoryDestination = {
  ...clipsDestination,
  label: LONG_DESTINATION_NAME,
  parentLabel: "個人のワークスペース",
  sourceName: LONG_DESTINATION_SOURCE,
};

export const mediumDestination: StoryDestination = {
  ...longDestination,
  label: "読書会で共有する記事と感想のデータベース",
};

export const shortDestination: StoryDestination = {
  ...clipsDestination,
  label: "Clips",
};

export const longDetailsDestination: StoryDestination = {
  ...longDestination,
  label: "読書会",
  sourceName: `${LONG_DESTINATION_SOURCE}。${LONG_DESTINATION_SOURCE}。${LONG_DESTINATION_SOURCE}。${LONG_DESTINATION_SOURCE}`,
};

export const veryLongDestination: StoryDestination = {
  ...longDestination,
  label: `${LONG_DESTINATION_NAME}。${LONG_DESTINATION_NAME}。${LONG_DESTINATION_NAME}`,
};

export const noUrlColumnForm: NotionForm = {
  ...form,
  urlPropertyId: undefined,
};

export function storyRuntime(
  storyForm: NotionForm = form,
  schemaProperties: NotionDatabaseSchema["properties"] = properties,
  destination: StoryDestination = clipsDestination
): PopupRuntime {
  const base = createStoryPopupRuntime({
    local: { notionApiToken: "ntn_story_dummy", notionForms: [storyForm] },
  });
  function sendMessageToBackground<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (!parsed.success) {
      return base.sendMessageToBackground(request);
    }
    switch (parsed.output.action) {
      case "notionReadForms":
        return Promise.resolve(Result.succeed(Result.succeed([storyForm])));
      case "notionResolveDestinations":
        return Promise.resolve(
          Result.succeed(
            Result.succeed([{ ...destination, connectionId: "a".repeat(64) }])
          )
        );

      case "notionGetDatabaseSchema":
        return Promise.resolve(
          Result.succeed(
            Result.succeed({
              databaseId,
              dataSourceId: parsed.output.dataSourceId,
              properties: schemaProperties,
            })
          )
        );
      case "notionCreateOption": {
        const { name, propertyId } = parsed.output;
        return Promise.resolve(
          Result.succeed(
            Result.succeed({
              optionId: CREATED_OPTION_ID,
              properties: schemaProperties.map((property) =>
                property.id === propertyId && "options" in property
                  ? {
                      ...property,
                      options: [
                        ...property.options,
                        { id: CREATED_OPTION_ID, name },
                      ],
                    }
                  : property
              ),
            })
          )
        );
      }
      case "notionListDatabases":
        return Promise.resolve(
          Result.succeed(
            Result.succeed({
              incomplete: false,
              options: [
                destination,
                {
                  databaseId: "00000000-0000-4000-8000-000000000003",
                  dataSourceId: "00000000-0000-4000-8000-000000000004",
                  label: "Web Clips",
                  sourceName: "Archive",
                },
                {
                  databaseId,
                  dataSourceId: nextSourceId,
                  label: "Reading Room",
                  parentLabel: "Library",
                  sourceName: "Book Notes",
                },
              ],
            })
          )
        );
      default:
        return Promise.resolve(Result.fail("Unexpected Notion story request"));
    }
  }
  return { ...base, sendMessageToBackground };
}

export const editReturnFormId = form.id;

export function editReturnStoryRuntime(
  readTab: () => ActiveTabInfo | null,
  storyForm: NotionForm = form
): PopupRuntime {
  const base = storyRuntime(storyForm);
  let forms = [storyForm];
  function sendMessageToBackground<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (!parsed.success) {
      return base.sendMessageToBackground(request);
    }
    if (parsed.output.action === "notionReadForms") {
      return Promise.resolve(Result.succeed(Result.succeed(forms)));
    }
    if (
      parsed.output.action === "notionMutateForm" &&
      parsed.output.mutation.operation === "update"
    ) {
      const { form: updated } = parsed.output.mutation;
      forms = [{ ...updated, revision: updated.revision + 1 }];
      return Promise.resolve(Result.succeed(Result.succeed(forms)));
    }
    return base.sendMessageToBackground(request);
  }
  const readTarget = async () => Result.succeed(readTab());
  return {
    ...base,
    getRecentWebTab: readTarget,
    getTab: readTarget,
    sendMessageToBackground,
  };
}

export function resolvingDestinationsStoryRuntime(): PopupRuntime {
  const base = storyRuntime();
  function sendMessageToBackground<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (!(parsed.success && parsed.output.action === "notionListDatabases")) {
      return base.sendMessageToBackground(request);
    }
    if (parsed.output.settle) {
      return new Promise(() => undefined);
    }
    return Promise.resolve(
      Result.succeed(
        Result.succeed({
          incomplete: false,
          options: [
            clipsDestination,
            {
              databaseId,
              dataSourceId: nextSourceId,
              label: "Reading Room",
              parentLabel: "Library",
              sourceName: "Book Notes",
            },
          ],
          resolving: true,
        })
      )
    );
  }
  return { ...base, sendMessageToBackground };
}

export function queryingDestinationsStoryRuntime(): PopupRuntime {
  const base = storyRuntime();
  function sendMessageToBackground<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (
      parsed.success &&
      parsed.output.action === "notionListDatabases" &&
      parsed.output.query !== undefined
    ) {
      return new Promise(() => undefined);
    }
    return base.sendMessageToBackground(request);
  }
  return { ...base, sendMessageToBackground };
}

type RateLimitedAction =
  | "notionGetDatabaseSchema"
  | "notionResolveDestinations";

function rateLimit(waitSeconds: number, rateLimitReason: string): NotionError {
  return {
    code: "rate_limited",
    kind: "rate-limited",
    rateLimitReason,
    retryAt: new Date(Date.now() + waitSeconds * 1000).toISOString(),
    status: 429,
  };
}

export function rateLimitedStoryRuntime(
  action: RateLimitedAction,
  waitSeconds: number,
  rateLimitReason: string
): PopupRuntime {
  const base = storyRuntime();
  function sendMessageToBackground<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (!(parsed.success && parsed.output.action === action)) {
      return base.sendMessageToBackground(request);
    }
    return Promise.resolve(
      Result.succeed(Result.fail(rateLimit(waitSeconds, rateLimitReason)))
    );
  }
  return { ...base, sendMessageToBackground };
}

export function staleStoryRuntime(
  minutesSinceFetch: number,
  waitSeconds: number,
  rateLimitReason: string
): PopupRuntime {
  const base = storyRuntime();
  const fetchedAt = new Date(
    Date.now() - minutesSinceFetch * 60 * 1000
  ).toISOString();
  function sendMessageToBackground<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (!parsed.success) {
      return base.sendMessageToBackground(request);
    }
    switch (parsed.output.action) {
      case "notionResolveDestinations":
        return Promise.resolve(
          Result.succeed(
            Result.succeed([
              { ...clipsDestination, connectionId: "a".repeat(64), fetchedAt },
            ])
          )
        );
      case "notionGetDatabaseSchema":
        return Promise.resolve(
          Result.succeed(
            Result.succeed({
              databaseId,
              dataSourceId,
              properties,
              stale: {
                error: rateLimit(waitSeconds, rateLimitReason),
                fetchedAt,
              },
            })
          )
        );
      default:
        return base.sendMessageToBackground(request);
    }
  }
  return { ...base, sendMessageToBackground };
}

const notionDestination = {
  databaseId: "4e51a10d-bce0-4b9f-9f09-2b5f0965ac0e",
  dataSourceId: "93d2ca1e-d2a7-4a11-9486-c8e8471a4b42",
  label: "記事一覧",
};

const otherNotionDestination = {
  databaseId: "6f1e0a52-3c1d-4b5a-8d77-2f0f5f4c9a10",
  dataSourceId: "9c3b7d21-5e8a-4f6b-a1c4-7d2e0b8f3a55",
  label: "読書メモ",
};

type StoryFormMutation = Extract<
  NotionRequest,
  { action: "notionMutateForm" }
>["mutation"];

function applyStoryFormMutation(
  forms: NotionForm[],
  mutation: StoryFormMutation
): Result.Result<NotionForm[], NotionError> {
  switch (mutation.operation) {
    case "create":
      return Result.succeed([...forms, { ...mutation.form, revision: 1 }]);
    case "delete":
      return Result.succeed(forms.filter(({ id }) => id !== mutation.formId));
    case "reorder": {
      const reordered = mutation.formIds.flatMap((formId) =>
        forms.filter(({ id }) => id === formId)
      );
      return mutation.formIds.length === forms.length &&
        reordered.length === forms.length
        ? Result.succeed(reordered)
        : Result.fail({ kind: "stale-form" });
    }
    default:
      return Result.succeed(forms);
  }
}

export function createNotionFirstFormRuntime(
  notionForms: NotionForm[] = [],
  listedDatabases: Result.Result<
    (typeof notionDestination)[],
    NotionError
  > = Result.succeed([notionDestination]),
  schemaProperties?: NotionDatabaseSchema["properties"]
): PopupRuntime {
  const base = createStoryPopupRuntime({
    local: { notionApiToken: "ntn_story_dummy", notionForms },
  });
  let firstSchema = true;

  async function mutateStoryForms(mutation: StoryFormMutation) {
    const stored = await base.storageLocalGet(["notionForms"]);
    if (Result.isFailure(stored)) {
      return stored;
    }
    const forms = applyStoryFormMutation(
      stored.value.notionForms ?? [],
      mutation
    );
    if (Result.isSuccess(forms)) {
      await base.storageLocalSet({ notionForms: forms.value });
    }
    return Result.succeed(forms);
  }

  function sendMessageToBackground<TRequest, TResponse>(
    message: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  async function sendMessageToBackground(
    message: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, message);
    if (!parsed.success) {
      return base.sendMessageToBackground(message);
    }
    const request = parsed.output;
    switch (request.action) {
      case "notionTestConnection":
        return Result.succeed(
          Result.succeed({
            botId: "55ebfb63-8350-4f6a-ae53-f9a35a07c42e",
            name: "Story Bot",
          })
        );
      case "notionListDatabases":
        return Result.succeed(
          Result.isFailure(listedDatabases)
            ? listedDatabases
            : Result.succeed({
                incomplete: false,
                options: listedDatabases.value,
              })
        );
      case "notionReadForms": {
        const stored = await base.storageLocalGet(["notionForms"]);
        return Result.isFailure(stored)
          ? stored
          : Result.succeed(Result.succeed(stored.value.notionForms ?? []));
      }
      case "notionResolveDestinations":
        return Result.succeed(
          Result.succeed(
            [notionDestination, otherNotionDestination].map((destination) => ({
              ...destination,
              connectionId: "a".repeat(64),
            }))
          )
        );
      case "notionGetDatabaseSchema": {
        const notes = firstSchema
          ? [{ id: "notes", name: "メモ", type: "rich_text" }]
          : [];
        firstSchema = false;
        const columns = schemaProperties ?? [
          { id: "title", name: "記事タイトル", type: "title" },
          ...notes,
        ];
        return Result.succeed(
          Result.succeed({
            databaseId: notionDestination.databaseId,
            dataSourceId: notionDestination.dataSourceId,
            properties: columns,
          })
        );
      }
      case "notionMutateForm":
        return mutateStoryForms(request.mutation);
      default:
        return Result.fail("Unexpected Notion story request");
    }
  }

  return { ...base, sendMessageToBackground };
}

export function createNotionTokenUnsetRuntime(): PopupRuntime {
  const base = createStoryPopupRuntime({ local: { notionForms: [] } });
  function sendMessageToBackground<TRequest, TResponse>(
    message: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    message: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, message);
    if (parsed.success && parsed.output.action === "notionReadForms") {
      return Promise.resolve(Result.succeed(Result.succeed([])));
    }
    return base.sendMessageToBackground(message);
  }
  return { ...base, sendMessageToBackground };
}

export const articleForms: NotionForm[] = [
  {
    ...form,
    databaseId: notionDestination.databaseId,
    dataSourceId: notionDestination.dataSourceId,
    defaults: [],
    urlPropertyId: undefined,
  },
  {
    ...form,
    databaseId: notionDestination.databaseId,
    dataSourceId: notionDestination.dataSourceId,
    defaults: [],
    id: "1b6c7f0e-5d0c-4f8b-9a43-0c5d2a1e7e11",
    urlPropertyId: undefined,
  },
];

export const sharedDestinationForms: NotionForm[] = [
  {
    ...articleForms[0],
    id: "2f6b1c3e-8a4d-4e0b-9c15-3a7d5e9f1b20",
  },
  {
    ...form,
    clipAction: "webpage-content",
    databaseId: notionDestination.databaseId,
    dataSourceId: notionDestination.dataSourceId,
    defaults: [
      { propertyId: "memo", type: "rich_text", value: "Notes" },
      { propertyId: "pinned", type: "checkbox", value: false },
      { propertyId: "status", type: "status", value: "inbox" },
    ],
    fieldSources: [
      { propertyId: "published", source: "publication-date", type: "date" },
      { propertyId: "category", source: "none", type: "select" },
    ],
    id: "7d4a9e1b-2c6f-4b83-a5d0-1e8c3f7b9a64",
  },
  {
    ...articleForms[0],
    databaseId: otherNotionDestination.databaseId,
    dataSourceId: otherNotionDestination.dataSourceId,
    id: "c1e5f8a3-6b2d-4a97-8e04-5d9b3c7a1f82",
  },
];

export const orderedForms: NotionForm[] = [
  sharedDestinationForms[0],
  sharedDestinationForms[2],
  sharedDestinationForms[1],
];

export const newFormProperties: NotionDatabaseSchema["properties"] = [
  { id: "title", name: "Name", type: "title" },
  { id: "source", name: "URL", type: "url" },
  {
    id: "status",
    name: "Status",
    options: [{ id: "inbox", name: "Inbox" }],
    type: "status",
  },
  { id: "tags", name: "Tags", options: tagOptions, type: "multi_select" },
  { id: "pinned", name: "Pinned", type: "checkbox" },
];
