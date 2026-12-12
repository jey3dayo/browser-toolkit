import { Result } from "@praha/byethrow";
import { fn } from "storybook/test";
import { safeParse } from "valibot";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseSchema,
  type NotionError,
  type NotionExistingPages,
  type NotionForm,
  type NotionRequest,
  NotionRequestSchema,
} from "@/schemas/notion";
import type { NotionBlock } from "@/schemas/notion_blocks";

export const TITLE_COLUMN = "記事タイトル";
export const TITLE_LINK = "タイトルのリンク";
export const STORY_TAB_TITLE =
  "Rust で作る非同期ランタイム入門: Future と Waker の仕組み";
export const STORY_TAB_URL =
  "https://example.com/articles/rust-async-runtime-basics";

export const schema: NotionDatabaseSchema = {
  databaseId: "83e076b0-c28d-43e7-9d5c-ca09aa784a8d",
  dataSourceId: "45f3a1c2-76c0-4b39-9cdb-98da2334757b",
  properties: [
    { id: "title", name: TITLE_COLUMN, type: "title" },
    { id: "notes", name: "メモ", type: "rich_text" },
    { id: "done", name: "確認済み", type: "checkbox" },
  ],
};

export const form: NotionForm = {
  clipAction: "bookmark",
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  defaults: [],
  defaultUrl: "https://example.test/default",
  detectExistingPages: false,
  id: "cab599e2-fed0-4506-84fa-9b00ada50792",
  revision: 1,
  schemaVersion: 2,
};

const CREATED_OPTION_ID = "created-option";

export const savedPage = {
  pageId: "0ea6f42e-b942-40dc-8392-07b79563c2b0",
  url: "https://www.notion.so/story-page",
};

export const storyImages = {
  "author-avatar": "https://images.example.com/authors/writer.jpg",
  "main-image": "https://images.example.com/cover.jpg",
  "site-icon": "https://images.example.com/favicon.ico",
};

export const STORY_BROKEN_IMAGE = "https://images.example.com/broken.jpg";

const heldStoryImages = new Map<string, (image: HTMLImageElement) => void>();

export function holdStoryImage(url: string) {
  const images = new Set<HTMLImageElement>();
  return {
    image: new Promise<HTMLImageElement>((resolve) => {
      heldStoryImages.set(url, (image) => {
        images.add(image);
        resolve(image);
      });
    }),
    pendingImage: () => [...images].find((image) => image.onload !== null),
    release: () => heldStoryImages.delete(url),
  };
}

function localStoryImage(url: string): string {
  if (new URL(url, window.location.href).hostname !== "images.example.com") {
    return url;
  }
  const name = url === STORY_BROKEN_IMAGE ? "missing.png" : "icon128.png";
  return new URL(`/images/${name}`, window.location.origin).href;
}

function stubStoryImageHost(): void {
  const { prototype } = HTMLImageElement;
  const { setAttribute } = prototype;
  const source = Object.getOwnPropertyDescriptor(prototype, "src");
  prototype.setAttribute = function setStoryImage(name: string, value: string) {
    const hold = name === "src" && heldStoryImages.get(value);
    if (hold) {
      hold(this);
      return;
    }
    setAttribute.call(
      this,
      name,
      name === "src" ? localStoryImage(value) : value
    );
  };
  if (source?.get && source.set) {
    const { get, set } = source;
    Object.defineProperty(prototype, "src", {
      configurable: true,
      enumerable: true,
      get,
      set(value: string) {
        const hold = heldStoryImages.get(value);
        if (hold) {
          hold(this);
          return;
        }
        set.call(this, localStoryImage(value));
      },
    });
  }
}

if (typeof HTMLImageElement !== "undefined") {
  stubStoryImageHost();
}

export type Scenario =
  | "success"
  | "unconfigured"
  | "empty"
  | "forbidden"
  | "pending"
  | "optionForbidden"
  | "lookupFailed"
  | "unknown";

type StoryDestination = Pick<
  NotionDatabaseSchema,
  "databaseId" | "dataSourceId"
> & { label: string };

export type ErrorSequence = { errors: NotionError[]; sent: number };

function failureFromSequence(sequence: ErrorSequence): NotionError | undefined {
  const { errors } = sequence;
  const next = errors[Math.min(sequence.sent, errors.length - 1)];
  sequence.sent += 1;
  return next;
}

export type StoryExtras = {
  createdPage?: unknown;
  destinationLabel?: string;
  destinations?: StoryDestination[];
  forms?: NotionForm[];
  existingPages?: NotionExistingPages;
  onRequest?: (request: NotionRequest) => void;
  overwriteError?: NotionError;
  createSequence?: ErrorSequence;
  overwriteSequence?: ErrorSequence;
  overwritePending?: boolean;
  readContent?: PopupRuntime["readNotionArticleContent"];
};

function createPageResult(
  scenario: Scenario,
  { createdPage, createSequence, existingPages }: StoryExtras
) {
  if (createSequence) {
    const next = failureFromSequence(createSequence);
    return next ? Result.fail(next) : Result.succeed(createdPage ?? savedPage);
  }
  if (existingPages) {
    return Result.succeed(existingPages);
  }
  switch (scenario) {
    case "forbidden":
      return Result.fail({ kind: "forbidden", status: 403 });
    case "unknown":
      return Result.fail({ kind: "unknown-outcome" });
    case "lookupFailed":
      return Result.fail({ kind: "network", step: "existing-pages" });
    default:
      return Result.succeed(createdPage ?? savedPage);
  }
}

function overwritePageResult(
  scenario: Scenario,
  { createdPage, overwriteError, overwriteSequence }: StoryExtras
) {
  if (overwriteSequence) {
    const next = failureFromSequence(overwriteSequence);
    return next ? Result.fail(next) : Result.succeed(createdPage ?? savedPage);
  }
  if (overwriteError) {
    return Result.fail(overwriteError);
  }
  switch (scenario) {
    case "forbidden":
      return Result.fail({ kind: "update-forbidden", status: 403 });
    case "unknown":
      return Result.fail({ kind: "unknown-outcome" });
    default:
      return Result.succeed(createdPage ?? savedPage);
  }
}

function pageWriteResult(
  output: NotionRequest,
  scenario: Scenario,
  extras: StoryExtras
) {
  switch (output.action) {
    case "notionCreatePage":
      return createPageResult(scenario, extras);
    case "notionOverwritePage":
      return overwritePageResult(scenario, extras);
    default:
      return;
  }
}

function holdsResponse(
  scenario: Scenario,
  { overwritePending }: StoryExtras,
  { action }: NotionRequest
): boolean {
  return (
    scenario === "pending" ||
    (overwritePending === true && action === "notionOverwritePage")
  );
}

export function createNotionStoryRuntime(
  scenario: Scenario,
  schemaOverride: NotionDatabaseSchema = schema,
  storyForm: NotionForm = form,
  extras: StoryExtras = {}
): PopupRuntime {
  const {
    destinationLabel = "記事データベース",
    destinations = [
      {
        databaseId: schema.databaseId,
        dataSourceId: schema.dataSourceId,
        label: destinationLabel,
      },
    ],
    forms = [storyForm],
    onRequest = () => undefined,
  } = extras;
  const base = createStoryPopupRuntime({
    activeTab: {
      id: 17,
      title: STORY_TAB_TITLE,
      url: STORY_TAB_URL,
    },
    local: {
      notionApiToken:
        scenario === "unconfigured" ? undefined : "ntn_story_dummy",
      notionForms: scenario === "empty" ? [] : forms,
    },
  });
  function sendMessageToBackground<TRequest, TResponse>(
    message: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  function sendMessageToBackground(
    message: unknown
  ): Promise<Result.Result<unknown, string>> {
    const request = safeParse(NotionRequestSchema, message);
    if (!request.success) {
      return base.sendMessageToBackground(message);
    }
    onRequest(request.output);
    if (request.output.action === "notionReadForms") {
      return Promise.resolve(
        Result.succeed(Result.succeed(scenario === "empty" ? [] : forms))
      );
    }
    if (request.output.action === "notionResolveDestinations") {
      return Promise.resolve(
        Result.succeed(
          Result.succeed(
            destinations.map((destination) => ({
              ...destination,
              connectionId: "a".repeat(64),
            }))
          )
        )
      );
    }
    if (request.output.action === "notionGetDatabaseSchema") {
      return Promise.resolve(
        Result.succeed(
          Result.succeed({
            ...schemaOverride,
            databaseId: request.output.databaseId,
            dataSourceId: request.output.dataSourceId,
          })
        )
      );
    }
    if (request.output.action === "notionCreateOption") {
      if (scenario === "optionForbidden") {
        return Promise.resolve(
          Result.succeed(Result.fail({ kind: "forbidden", status: 403 }))
        );
      }
      const { name, propertyId } = request.output;
      return Promise.resolve(
        Result.succeed(
          Result.succeed({
            optionId: CREATED_OPTION_ID,
            properties: schemaOverride.properties.map((property) =>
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
    const written = pageWriteResult(request.output, scenario, extras);
    if (!written) {
      return Promise.resolve(Result.fail("Unexpected Notion story request"));
    }
    if (holdsResponse(scenario, extras, request.output)) {
      return new Promise(() => undefined);
    }
    return Promise.resolve(Result.succeed(written));
  }
  return {
    ...base,
    openUrl: fn(),
    readNotionArticleContent:
      extras.readContent ?? base.readNotionArticleContent,
    sendMessageToBackground,
  };
}

export const webpageForm: NotionForm = {
  ...form,
  clipAction: "webpage-content",
  content: { imageSource: "main-image" },
};

const storyParagraph = (text: string): NotionBlock => ({
  paragraph: { rich_text: [{ text: { content: text }, type: "text" }] },
  type: "paragraph",
});

export const storyBody = {
  blocks: [storyParagraph("一段落目"), storyParagraph("二段落目")],
  truncated: false,
};

export const storyImageBlock: NotionBlock = {
  image: { external: { url: storyImages["main-image"] }, type: "external" },
  type: "image",
};

export function webpageRuntime(
  storyForm: NotionForm,
  extras: StoryExtras
): PopupRuntime {
  return {
    ...createNotionStoryRuntime("success", schema, storyForm, extras),
    readNotionArticle: async () => Result.succeed({ images: storyImages }),
  };
}
