import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { safeParse } from "valibot";
import {
  PopupContent,
  PopupContentBody,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { HomePane } from "@/popup/panes/HomePane";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  type NotionForm,
  NotionRequestSchema,
} from "@/schemas/notion";

const DATABASE = "83e076b0-c28d-43e7-9d5c-ca09aa784a8d";
const CONNECTION_ID = "a".repeat(64);
const TAB_URL = "https://shop.example.test/products/lagavulin-8";
const SITE_HOST = "shop.example.test";
export const CHIP_GROUP = "保存先の切り替え";
export const ICON = ".notion-destination-icon";
export const PIN = {
  emoji: "📌",
  type: "emoji",
} satisfies NotionDatabaseOption["icon"];

export type Destination = { id: string } & Pick<
  NotionDatabaseOption,
  "icon" | "label" | "parentLabel"
>;

export const schemaGate = { delayMs: 0 };

export function destination(
  index: number,
  label: string,
  parentLabel?: string
): Destination {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    label,
    ...(parentLabel && { parentLabel }),
  };
}

function formFor({ id }: Destination, index: number): NotionForm {
  return {
    clipAction: "bookmark",
    databaseId: DATABASE,
    dataSourceId: id,
    defaults: [],
    defaultUrl: "https://example.test/default",
    detectExistingPages: false,
    id: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`,
    revision: 1,
    schemaVersion: 2,
  };
}

export function createChipRuntime({
  destinations,
  lastFormIndex,
  siteFormIndex,
}: {
  destinations: Destination[];
  lastFormIndex: number;
  siteFormIndex?: number;
}): PopupRuntime {
  const forms = destinations.map(formFor);
  const base = createStoryPopupRuntime({
    activeTab: { id: 17, title: "LAGAVULIN 8年", url: TAB_URL },
    local: {
      notionApiToken: "ntn_story_dummy",
      notionForms: forms,
      notionLastFormId: forms[lastFormIndex]?.id,
      notionSiteForms:
        siteFormIndex === undefined
          ? undefined
          : [{ formId: forms[siteFormIndex].id, host: SITE_HOST, usedAt: 1 }],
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
        return Promise.resolve(Result.succeed(Result.succeed(forms)));
      case "notionResolveDestinations":
        return Promise.resolve(
          Result.succeed(
            Result.succeed(
              request.output.destinations.flatMap((pair) => {
                const match = destinations.find(
                  ({ id }) => id === pair.dataSourceId
                );
                return match
                  ? [
                      {
                        ...pair,
                        connectionId: CONNECTION_ID,
                        ...(match.icon && { icon: match.icon }),
                        label: match.label,
                        ...(match.parentLabel && {
                          parentLabel: match.parentLabel,
                        }),
                      },
                    ]
                  : [];
              })
            )
          )
        );
      case "notionGetDatabaseSchema": {
        const schema: NotionDatabaseSchema = {
          databaseId: request.output.databaseId,
          dataSourceId: request.output.dataSourceId,
          properties: [{ id: "title", name: "名前", type: "title" }],
        };
        return new Promise((resolve) => {
          setTimeout(
            () => resolve(Result.succeed(Result.succeed(schema))),
            schemaGate.delayMs
          );
        });
      }
      default:
        return Promise.resolve(Result.fail("Unexpected Notion story request"));
    }
  }
  return { ...base, openUrl: fn(), sendMessageToBackground };
}

export function PopupHome(
  props: React.ComponentProps<typeof HomePane>
): React.JSX.Element {
  return (
    <PopupShell>
      <PopupContent>
        <PopupContentBody>
          <HomePane {...props} />
        </PopupContentBody>
      </PopupContent>
    </PopupShell>
  );
}

export const chipStoryMeta = {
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
} satisfies Meta<typeof PopupHome>;

export function storyArgs(
  runtime: PopupRuntime
): StoryObj<typeof chipStoryMeta>["args"] {
  return {
    clipIntent: null,
    clipTabId: null,
    isActive: true,
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime,
  };
}
