import { Result } from "@praha/byethrow";
import type { PaneSurface } from "@/popup/panes";
import {
  createNotionClipDraft,
  type NotionClipDraft,
  type NotionTabInput,
  needsNotionArticleMetadata,
  notionImageSources,
  readNotionClipSchema,
  readNotionTab,
} from "@/popup/panes/notion/notionClipInput";
import {
  type ClipLoadFailure,
  type ClipTarget,
  tabTarget,
} from "@/popup/panes/notion/notionClipState";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionError, NotionForm } from "@/schemas/notion";

type NotionTabWatch = ReturnType<PopupRuntime["watchNotionTab"]>;

type NotionArticleRead = Awaited<ReturnType<PopupRuntime["readNotionArticle"]>>;

type PageSnapshot = {
  article: NotionArticleRead | undefined;
  tab: NotionTabInput;
};

async function readNotionArticleFor(
  runtime: PopupRuntime,
  form: NotionForm,
  tab: NotionTabInput,
  watch: NotionTabWatch | undefined
): Promise<NotionArticleRead | undefined> {
  if (tab.id === undefined || !tab.url || !needsNotionArticleMetadata(form)) {
    return undefined;
  }
  const reading = runtime.readNotionArticle({
    id: tab.id,
    imageSources: notionImageSources(form),
    url: tab.url,
  });
  if (!watch) {
    return reading;
  }
  return await Promise.race([
    reading,
    watch.expired().then((): NotionArticleRead => Result.fail("unavailable")),
  ]);
}

function articleTabChanged(article: NotionArticleRead | undefined) {
  return Boolean(
    article && Result.isFailure(article) && article.error === "tab-changed"
  );
}

async function rereadPageAfterReload(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  clipTabId: number | null,
  first: NotionTabInput,
  watch: NotionTabWatch
): Promise<Result.Result<PageSnapshot, NotionError>> {
  await watch.settled();
  const reloadsBefore = watch.reloads();
  const article = await readNotionArticleFor(runtime, form, first, watch);
  const tab = await readNotionTab(runtime, surface, clipTabId);
  if (
    watch.reloads() > reloadsBefore ||
    watch.changed() ||
    articleTabChanged(article) ||
    tab.navigating ||
    tab.reloading ||
    tab.id !== first.id ||
    tab.url !== first.url
  ) {
    return Result.fail({ kind: "tab-changed" });
  }
  return Result.succeed({ article, tab });
}

async function readPageSnapshot(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  clipTabId: number | null,
  tab: NotionTabInput,
  watch: NotionTabWatch | undefined
): Promise<Result.Result<PageSnapshot, NotionError>> {
  await watch?.settled();
  const article = await readNotionArticleFor(runtime, form, tab, watch);
  if (watch?.changed() || articleTabChanged(article)) {
    return Result.fail({ kind: "tab-changed" });
  }
  if (watch && (tab.loading || watch.reloads() > 0)) {
    return rereadPageAfterReload(runtime, surface, form, clipTabId, tab, watch);
  }
  return Result.succeed({ article, tab });
}

async function draftFromTab(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  tabId: number | null,
  isCurrent: () => boolean,
  tab: NotionTabInput,
  pendingSchema: ReturnType<typeof readNotionClipSchema>
): Promise<Result.Result<NotionClipDraft, NotionError> | undefined> {
  if (tab.navigating) {
    return Result.fail({ kind: "tab-changed" });
  }
  const watch =
    tab.id !== undefined && tab.url
      ? runtime.watchNotionTab({ id: tab.id, url: tab.url })
      : undefined;
  try {
    const schema = await pendingSchema;
    if (!isCurrent()) {
      return undefined;
    }
    if (watch?.changed()) {
      return Result.fail({ kind: "tab-changed" });
    }
    if (Result.isFailure(schema)) {
      return schema;
    }
    const snapshot = await readPageSnapshot(
      runtime,
      surface,
      form,
      tabId,
      tab,
      watch
    );
    if (!isCurrent()) {
      return undefined;
    }
    if (Result.isFailure(snapshot)) {
      return snapshot;
    }
    const { article } = snapshot.value;
    const metadata =
      article && Result.isSuccess(article) ? article.value : undefined;
    return Result.succeed(
      createNotionClipDraft(form, schema.value, snapshot.value.tab, metadata)
    );
  } finally {
    watch?.stop();
  }
}

export async function loadClipDraft(
  runtime: PopupRuntime,
  surface: PaneSurface,
  form: NotionForm,
  clipTabId: number | null,
  isCurrent: () => boolean,
  expected?: ClipTarget
): Promise<Result.Result<NotionClipDraft, ClipLoadFailure> | undefined> {
  const pendingSchema = readNotionClipSchema(runtime, form);
  const tabId = expected?.id ?? clipTabId;
  const tab = await readNotionTab(runtime, surface, tabId);
  if (!isCurrent()) {
    return undefined;
  }
  if (expected && !(tab.id === expected.id && tab.url === expected.url)) {
    return Result.fail({ error: { kind: "target-lost" }, target: expected });
  }
  const target = expected ?? tabTarget(tab);
  const draft = await draftFromTab(
    runtime,
    surface,
    form,
    tabId,
    isCurrent,
    tab,
    pendingSchema
  );
  return draft && Result.isFailure(draft)
    ? Result.fail({ error: draft.error, target })
    : draft;
}
