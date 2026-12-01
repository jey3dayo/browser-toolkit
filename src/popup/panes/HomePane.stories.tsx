import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";
import { safeParse } from "valibot";
import {
  PopupContent,
  PopupContentBody,
  PopupContentHeader,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { HomePane } from "@/popup/panes/HomePane";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseSchema,
  type NotionForm,
  NotionRequestSchema,
} from "@/schemas/notion";

const ENGINE_COUNT = 14;
const PROPERTY_COUNT = 12;

const engines = Array.from({ length: ENGINE_COUNT }, (_, index) => ({
  enabled: true,
  id: `engine:${index}`,
  name: `検索エンジン ${index + 1}`,
  urlTemplate: `https://search-${index}.test/?q={query}`,
}));

const schema: NotionDatabaseSchema = {
  databaseId: "83e076b0-c28d-43e7-9d5c-ca09aa784a8d",
  dataSourceId: "45f3a1c2-76c0-4b39-9cdb-98da2334757b",
  properties: [
    { id: "title", name: "記事タイトル", type: "title" },
    ...Array.from({ length: PROPERTY_COUNT }, (_, index) => ({
      id: `text-${index}`,
      name: `メモ ${index + 1}`,
      type: "rich_text" as const,
    })),
  ],
};

const form: NotionForm = {
  clipAction: "bookmark",
  databaseId: schema.databaseId,
  dataSourceId: schema.dataSourceId,
  defaults: [],
  defaultUrl: "https://example.test/default",
  detectExistingPages: false,
  id: "cab599e2-fed0-4506-84fa-9b00ada50792",
  revision: 1,
  schemaVersion: 1,
};

function createHomeStoryRuntime(): PopupRuntime {
  const base = createStoryPopupRuntime({
    activeTab: {
      id: 17,
      title: "タブのタイトル",
      url: "https://example.test/article",
    },
    local: {
      notionApiToken: "ntn_story_dummy",
      notionForms: [form],
      notionLastFormId: form.id,
    },
    sync: {
      searchEngineGroups: [
        {
          enabled: true,
          engineIds: engines.slice(0, 3).map(({ id }) => id),
          id: "group:first",
          name: "まとめて検索",
        },
      ],
      searchEngines: engines,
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
    switch (request.output.action) {
      case "notionReadForms":
        return Promise.resolve(Result.succeed(Result.succeed([form])));
      case "notionResolveDestinations":
        return Promise.resolve(
          Result.succeed(
            Result.succeed([
              {
                connectionId: "a".repeat(64),
                databaseId: schema.databaseId,
                dataSourceId: schema.dataSourceId,
                label: "Web Clips",
              },
            ])
          )
        );
      case "notionGetDatabaseSchema":
        return Promise.resolve(Result.succeed(Result.succeed(schema)));
      default:
        return Promise.resolve(Result.fail("Unexpected Notion story request"));
    }
  }
  return { ...base, openUrl: fn(), sendMessageToBackground };
}

function PopupHome(
  props: React.ComponentProps<typeof HomePane>
): React.JSX.Element {
  return (
    <PopupShell>
      <PopupContent>
        <PopupContentHeader>
          <h1 className="content-title">ホーム</h1>
        </PopupContentHeader>
        <PopupContentBody>
          <HomePane {...props} />
        </PopupContentBody>
      </PopupContent>
    </PopupShell>
  );
}

const meta = {
  argTypes: {
    navigate: { control: false },
    notify: { control: false },
    runtime: { control: false },
  },
  component: PopupHome,
  globals: { viewport: { value: "popup" } },
  parameters: {
    layout: "fullscreen",
    viewport: {
      options: {
        popup: {
          name: "Popup 800×600",
          styles: { height: "600px", width: "800px" },
        },
      },
    },
  },
  tags: ["test"],
  title: "Popup/Panes/Home",
} satisfies Meta<typeof PopupHome>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ManyEnginesAndProperties: Story = {
  args: {
    clipIntent: null,
    clipTabId: null,
    isActive: true,
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime: createHomeStoryRuntime(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const search = canvas.getByRole("searchbox", { name: "検索語" });
    await expect(
      await canvas.findByRole("heading", { name: "Web Clips" })
    ).toBeVisible();
    await expect(search).toHaveFocus();
    await expect(
      await canvas.findByRole("button", {
        name: `検索エンジン ${ENGINE_COUNT}`,
      })
    ).toBeVisible();

    const viewportHeight =
      canvasElement.ownerDocument.documentElement.clientHeight;
    const save = canvas.getByRole("button", { name: "保存" });
    const destination = canvas.getByText("Web Clips に保存");
    await waitFor(() => {
      expect(search.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
      expect(destination.getBoundingClientRect().top).toBeGreaterThan(
        search.getBoundingClientRect().bottom
      );
      expect(save.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        viewportHeight
      );
    });

    const saveRect = save.getBoundingClientRect();
    await expect(destination.getBoundingClientRect().bottom).toBeGreaterThan(
      saveRect.top
    );
    const belowSave = canvasElement.ownerDocument.elementFromPoint(
      saveRect.left,
      viewportHeight - 1
    );
    await expect(belowSave?.closest(".notion-editor-footer")).toBeTruthy();
  },
};
