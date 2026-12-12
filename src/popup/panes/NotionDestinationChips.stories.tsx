import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/tokens/components.css";

import { Result } from "@praha/byethrow";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { safeParse } from "valibot";
import {
  PopupContent,
  PopupContentBody,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { HomePane } from "@/popup/panes/HomePane";
import {
  CONTRAST_AA,
  contrast,
  outlineContrast,
  required,
  tabTo,
} from "@/popup/panes/notionStoryMeasure";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionDatabaseOption,
  type NotionDatabaseSchema,
  type NotionForm,
  NotionRequestSchema,
} from "@/schemas/notion";
import {
  holdStoryImage,
  STORY_BROKEN_IMAGE,
  storyImages,
} from "./notionClipStoryFixtures";

const DATABASE = "83e076b0-c28d-43e7-9d5c-ca09aa784a8d";
const CONNECTION_ID = "a".repeat(64);
const TAB_URL = "https://shop.example.test/products/lagavulin-8";
const SITE_HOST = "shop.example.test";
const CHIP_GROUP = "保存先の切り替え";
const OTHER = "その他";
const WEB_CLIPS_CHIP = /^Web Clips/u;
const WEB_CLIPS_ROW = /^「Web Clips/u;
const INBOX_LABEL = /^Inbox/u;
const HELD_BODY = ".notion-clip-body[data-held]";

function opacityOf(element: Element): number {
  return Number(getComputedStyle(element).opacity);
}
const LIQUOR_CHIP = /^種類（酒）/u;
const READING_LOG_ROW = /^「読書ログ/u;
const READING_LOG_CHIP = /^読書ログ/u;
const LONG_NAME =
  "記事を読んだあとに書き残しておく感想とメモをためておく保存先";

type Destination = { id: string } & Pick<
  NotionDatabaseOption,
  "icon" | "label" | "parentLabel"
>;

const ICON_SELECTOR = ".notion-destination-icon";
const EXTERNAL_ICON = {
  external: { url: storyImages["site-icon"] },
  type: "external",
} satisfies NotionDatabaseOption["icon"];

const schemaGate = { delayMs: 0 };

function destination(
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

function createChipRuntime({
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
        const { databaseId, dataSourceId } = request.output;
        const schema: NotionDatabaseSchema = {
          databaseId,
          dataSourceId,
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

function PopupHome(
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
  title: "Popup/Panes/Notion/Destination chips",
} satisfies Meta<typeof PopupHome>;

export default meta;
type Story = StoryObj<typeof meta>;

function storyArgs(runtime: PopupRuntime): Story["args"] {
  return {
    clipIntent: null,
    clipTabId: null,
    isActive: true,
    navigate: fn(),
    notify: { error: fn(), info: fn(), success: fn() },
    runtime,
  };
}

const THREE = [
  destination(1, "Web Clips"),
  destination(2, "種類（酒）"),
  destination(3, "読書ログ"),
];

export const Default: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: THREE,
      lastFormIndex: 1,
    })
  ),
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    const chips = within(group).getAllByRole("button");
    await expect(chips.map((chip) => chip.textContent)).toEqual([
      "種類（酒）",
      "Web Clips",
      "読書ログ",
    ]);
    await expect(chips[0]).toHaveAttribute("aria-pressed", "true");
    await expect(chips[1]).toHaveAttribute("aria-pressed", "false");
    await expect(chips.some((chip) => chip.hasAttribute("title"))).toBe(false);
    const other = canvas.getByRole("button", { name: OTHER });
    await expect(other).toBeVisible();
    const heights = new Set(
      [...chips, other].map((chip) => chip.getBoundingClientRect().height)
    );
    await expect(heights.size).toBe(1);

    const heading = await canvas.findByRole("heading", {
      level: 1,
      name: "種類（酒）",
    });
    await expect(canvas.getAllByRole("heading", { level: 1 })).toEqual([
      heading,
    ]);
    await expect(heading.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await expect(
      await canvas.findByRole("form", { name: "種類（酒）" })
    ).toBeVisible();
    await expect(canvas.queryByText("保存先")).not.toBeInTheDocument();
    await expect(
      canvas.queryByRole("button", { name: "保存先を切り替え" })
    ).not.toBeInTheDocument();
    await expect(
      canvas.getByRole("button", { name: "このフォームを編集" })
    ).toBeVisible();

    const selected = getComputedStyle(chips[0]);
    const unselected = getComputedStyle(chips[1]);
    await expect(selected.borderColor).not.toBe(unselected.borderColor);
    await expect(selected.borderColor).not.toBe(selected.backgroundColor);
    await expect(selected.backgroundColor).not.toBe(unselected.backgroundColor);
    await expect(Number(selected.fontWeight)).toBeGreaterThan(
      Number(unselected.fontWeight)
    );
    await expect(Math.min(...chips.map(contrast))).toBeGreaterThanOrEqual(
      CONTRAST_AA
    );

    await tabTo(chips[0]);
    await expect(chips[0]).toHaveFocus();
    await expect(chips[0].matches(":focus-visible")).toBe(true);
    await expect(selected.outlineWidth).toBe("2px");
    await expect(selected.outlineOffset).toBe("2px");
    await expect(outlineContrast(chips[0])).toBeGreaterThanOrEqual(3);
  },
};

export const DefaultDark: Story = {
  ...Default,
  globals: { theme: "dark" },
};

export const Switching: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: THREE,
      lastFormIndex: 1,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    await canvas.findByRole("form", { name: "種類（酒）" });
    const next = within(group).getByRole("button", { name: WEB_CLIPS_CHIP });
    const name = required(next.getAttribute("aria-label"), "Web Clips name");
    const row = required(
      group.closest<HTMLElement>(".notion-destination-chip-list"),
      "destination chip row"
    );
    const buttons = [
      ...within(group).getAllByRole("button"),
      canvas.getByRole("button", { name: OTHER }),
    ];
    const layout = () =>
      buttons.map((button) => {
        const { left, top, width } = button.getBoundingClientRect();
        return { left, top, width };
      });
    const gap = Number.parseFloat(getComputedStyle(row).columnGap);
    const fit = layout().reduce(
      (total, { width }) => total + width,
      gap * (buttons.length - 1)
    );
    row.style.maxInlineSize = `${Math.ceil(fit)}px`;
    const before = layout();
    await expect(new Set(before.map(({ top }) => top)).size).toBe(1);

    await userEvent.click(next);
    await waitFor(() => expect(next).toHaveAttribute("aria-pressed", "true"));
    await expect(
      await canvas.findByRole("heading", { name: "Web Clips" })
    ).toBeVisible();
    await expect(
      within(group).getByRole("button", { name: LIQUOR_CHIP })
    ).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(layout()).toEqual(before));
    await expect(next).toHaveAccessibleName(name);
    await expect(next).not.toHaveAttribute("title");
  },
};

export const KeepsBodyWhileSwitching: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: THREE,
      lastFormIndex: 1,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    const card = group.closest<HTMLElement>(".pane-surface");
    const before = card?.getBoundingClientRect().height ?? 0;
    const chipHeight =
      within(group).getAllByRole("button")[0]?.getBoundingClientRect().height ??
      0;
    const gearHeight =
      canvasElement
        .querySelector(".notion-destination-chips .notion-clip-edit")
        ?.getBoundingClientRect().height ?? 0;
    await expect(Math.abs(chipHeight - gearHeight)).toBeLessThanOrEqual(1);
    schemaGate.delayMs = 700;
    try {
      await userEvent.click(
        within(group).getByRole("button", { name: WEB_CLIPS_CHIP })
      );
      const held = canvasElement.querySelector(HELD_BODY);
      if (!held) {
        throw new Error("held body missing");
      }
      await expect(canvas.getByLabelText("名前")).toBeInTheDocument();
      const method = canvas.getByRole("radiogroup", { name: "内容" });
      await expect(held.contains(method)).toBe(true);
      await expect(method.closest("[inert]")).toBe(held);
      await expect(card?.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        before
      );
      await new Promise((resolve) => {
        setTimeout(resolve, 60);
      });
      await expect(opacityOf(held)).toBe(1);
      await waitFor(() => expect(opacityOf(held)).toBeLessThan(1), {
        timeout: 600,
      });
    } finally {
      schemaGate.delayMs = 0;
    }
    await waitFor(
      () => expect(canvasElement.querySelector(HELD_BODY)).toBeNull(),
      { timeout: 2000 }
    );
    await expect(canvas.getByLabelText("名前")).toBeInTheDocument();
  },
};

export const Keyboard: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: THREE,
      lastFormIndex: 1,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    const [selected, next] = within(group).getAllByRole("button");
    selected.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(next).toHaveFocus();
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    await expect(next).toHaveAttribute("aria-pressed", "false");

    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(next).toHaveAttribute("aria-pressed", "true"));
    await expect(next).toHaveFocus();
    await expect(selected).toHaveAttribute("aria-pressed", "false");
  },
};

const LONG_DESTINATIONS: Destination[] = [
  { ...destination(1, LONG_NAME), icon: { emoji: "📌", type: "emoji" } },
  { ...destination(2, `${LONG_NAME}（予備）`), icon: EXTERNAL_ICON },
  {
    ...destination(3, "Web Clips"),
    icon: { external: { url: STORY_BROKEN_IMAGE }, type: "external" },
  },
];

export const LongNames: Story = {
  args: storyArgs(
    createChipRuntime({ destinations: LONG_DESTINATIONS, lastFormIndex: 0 })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    const row = group.closest<HTMLElement>(".notion-destination-chips");
    const chips = await waitFor(() => {
      const buttons = within(group).getAllByRole("button");
      expect(buttons).toHaveLength(LONG_DESTINATIONS.length);
      return buttons;
    });
    await expect(chips[0].querySelector(ICON_SELECTOR)).toHaveTextContent("📌");
    await expect(chips[0]).toHaveAccessibleName(
      `${LONG_NAME} · リンクのみ · タイトルに元 URL`
    );
    const image = await waitFor(() =>
      required(
        chips[1].querySelector<HTMLImageElement>(`img${ICON_SELECTOR}`),
        "destination image"
      )
    );
    await waitFor(() => expect(image.naturalWidth).toBeGreaterThan(0));
    const imageRect = image.getBoundingClientRect();
    await expect(imageRect.width).toBe(
      chips[1].getBoundingClientRect().height / 2
    );
    await expect(imageRect.height).toBe(imageRect.width);
    await waitFor(() =>
      expect(chips[2].querySelector(ICON_SELECTOR)).not.toBeInTheDocument()
    );
    await expect(chips[0]).toHaveAttribute(
      "title",
      expect.stringContaining(LONG_NAME)
    );
    const label = required(
      chips[0].querySelector(".notion-destination-chip-label > span"),
      "destination chip label"
    );
    await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    await expect(getComputedStyle(label).textOverflow).toBe("ellipsis");
    const tail = required(
      chips[1].querySelector(".notion-destination-chip-keep > span"),
      "destination name suffix"
    );
    await expect(tail).toHaveTextContent("（予備）");
    await expect(tail.scrollWidth).toBeLessThanOrEqual(tail.clientWidth);
    const root = canvasElement.ownerDocument.documentElement;
    await expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    const rowRight = (row?.getBoundingClientRect().right ?? 0) + 1;
    await expect(
      chips.every((chip) => chip.getBoundingClientRect().right <= rowRight)
    ).toBe(true);

    const first = chips[0].getBoundingClientRect();
    const gear = canvas
      .getByRole("button", { name: "このフォームを編集" })
      .getBoundingClientRect();
    const other = canvas
      .getByRole("button", { name: OTHER })
      .getBoundingClientRect();
    await expect(other.top).toBeGreaterThanOrEqual(first.bottom);
    await expect(gear.top).toBeLessThan(first.bottom);
    await expect(gear.bottom).toBeGreaterThan(first.top);
    await expect(gear.right).toBeLessThanOrEqual(rowRight);

    const widths = chips.map((chip) => getComputedStyle(chip).width);
    const tops = chips.map((chip) => chip.offsetTop);
    await userEvent.click(chips[1]);
    await waitFor(() =>
      expect(chips[1]).toHaveAttribute("aria-pressed", "true")
    );
    await expect(chips.map((chip) => getComputedStyle(chip).width)).toEqual(
      widths
    );
    await expect(chips.map((chip) => chip.offsetTop)).toEqual(tops);
  },
};

export const LongNamesDark: Story = {
  ...LongNames,
  args: storyArgs(
    createChipRuntime({ destinations: LONG_DESTINATIONS, lastFormIndex: 0 })
  ),
  globals: { theme: "dark" },
};

function destinationGeometry(element: HTMLElement) {
  const { left, top, width } = element.getBoundingClientRect();
  return { left, top, width };
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function delayedDestinationIcon(
  chips: boolean,
  outcome: "success" | "error" | "timeout"
): Story {
  const url = `https://images.example.com/held-${chips ? "chips" : "heading"}-${outcome}.png`;
  const first = {
    ...destination(1, "Web Clips"),
    icon: { external: { url }, type: "external" },
  } satisfies Destination;
  const destinations = chips ? [first, destination(2, "読書ログ")] : [first];
  return {
    args: storyArgs(createChipRuntime({ destinations, lastFormIndex: 0 })),
    play: async ({ canvasElement, mount }) => {
      const held = holdStoryImage(url);
      try {
        const canvas = await mount();
        const image = await held.image;
        await nextPaint();
        await expect(canvas.getByText("読み込み中")).toBeVisible();
        await expect(canvas.queryByRole("form")).not.toBeInTheDocument();
        await expect(
          canvas.queryByRole("group", { name: CHIP_GROUP })
        ).not.toBeInTheDocument();
        if (outcome === "success") {
          held.release();
          image.src = url;
        } else if (outcome === "error") {
          image.dispatchEvent(new Event("error"));
        }
        const form = await canvas.findByRole(
          "form",
          { name: first.label },
          { timeout: 2000 }
        );
        const heading = canvas.getByRole("heading", {
          level: 1,
          name: first.label,
        });
        await expect(form).toHaveAttribute("aria-labelledby", heading.id);
        const buttons = chips ? await fittedChips(canvasElement) : [];
        const input = within(form).getByRole("textbox", { name: "名前" });
        await waitFor(() => expect(input).toHaveFocus());
        const layout = () => ({
          buttons: buttons.map((button) => ({
            geometry: destinationGeometry(button),
            pressed: button.getAttribute("aria-pressed"),
          })),
          heading: destinationGeometry(heading),
          input: destinationGeometry(input),
        });
        const before = layout();
        if (outcome === "success") {
          await waitFor(() => {
            const visible = required(
              canvasElement.querySelector<HTMLImageElement>(
                `img${ICON_SELECTOR}`
              ),
              "destination image"
            );
            expect(visible.naturalWidth).toBeGreaterThan(0);
          });
        } else {
          await expect(canvasElement.querySelector(ICON_SELECTOR)).toBeNull();
        }
        await userEvent.keyboard("{End} 編集中");
        image.dispatchEvent(new Event("load"));
        await nextPaint();
        await expect(layout()).toEqual(before);
        await expect(input).toHaveFocus();
        await expect(input).toHaveValue("LAGAVULIN 8年 編集中");
        await expect(canvas.getByRole("form", { name: first.label })).toBe(
          form
        );
      } finally {
        held.release();
      }
    },
  };
}

async function fittedChips(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const group = await canvas.findByRole("group", { name: CHIP_GROUP });
  const row = required(
    group.closest<HTMLElement>(".notion-destination-chip-list"),
    "destination chip row"
  );
  const buttons = [
    ...within(group).getAllByRole("button"),
    canvas.getByRole("button", { name: OTHER }),
  ];
  const gap = Number.parseFloat(getComputedStyle(row).columnGap);
  const width = buttons.reduce(
    (fit, button) => fit + button.getBoundingClientRect().width,
    gap * (buttons.length - 1)
  );
  row.style.maxInlineSize = `${Math.ceil(width)}px`;
  await expect(new Set(buttons.map((button) => button.offsetTop)).size).toBe(1);
  await expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
  return buttons;
}

export const DelayedChipIconSuccess = delayedDestinationIcon(true, "success");
export const DelayedChipIconFailure = delayedDestinationIcon(true, "error");
export const ChipIconTimeout = delayedDestinationIcon(true, "timeout");
export const DelayedHeadingIconFailure = delayedDestinationIcon(false, "error");

export const Dark: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: THREE,
      lastFormIndex: 1,
    })
  ),
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    const [selected, unselected] = within(group).getAllByRole("button");
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    const rest = getComputedStyle(unselected);
    await expect(rest.borderColor).not.toBe(rest.backgroundColor);
    const restBorder = rest.borderColor;
    const restBackground = rest.backgroundImage;
    if (!("__vitest_browser__" in globalThis)) {
      return;
    }
    const { userEvent: pointer } = await import("vitest/browser");
    await pointer.hover(unselected);
    await waitFor(() => {
      const hovered = getComputedStyle(unselected);
      expect(hovered.borderColor).not.toBe(restBorder);
      expect(hovered.backgroundImage).not.toBe(restBackground);
    });
  },
};

export const SameNames: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [
        destination(1, "Inbox", "Home"),
        destination(2, "Inbox", "Work"),
        destination(3, "Web Clips"),
      ],
      lastFormIndex: 0,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    const chips = within(group).getAllByRole("button");
    const texts = chips.map((chip) => chip.textContent);
    await expect(new Set(texts).size).toBe(3);
    await expect(texts[0]).toContain("Home");
    await expect(texts[1]).toContain("Work");
    await expect(chips[0]).toHaveAttribute(
      "aria-label",
      expect.stringMatching(INBOX_LABEL)
    );
    await expect(chips[2]).not.toHaveAttribute("title");
    const label = required(
      chips[0]?.querySelector(".notion-destination-chip-label"),
      "chip label"
    );
    const keep = required(
      chips[0]?.querySelector(".notion-destination-chip-keep"),
      "chip suffix"
    );
    await expect(
      Math.abs(
        keep.getBoundingClientRect().left - label.getBoundingClientRect().right
      )
    ).toBeLessThan(0.5);
  },
};

export const MoreFormsThanChips: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [
        ...THREE,
        destination(4, "メモ"),
        destination(5, "レシピ"),
      ],
      lastFormIndex: 3,
      siteFormIndex: 4,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    await expect(
      within(group)
        .getAllByRole("button")
        .map((chip) => chip.textContent)
    ).toEqual(["レシピ", "メモ", "Web Clips"]);

    await userEvent.click(canvas.getByRole("button", { name: OTHER }));
    await expect(
      await canvas.findByRole("heading", { name: "保存先を選択" })
    ).toBeVisible();
    await expect(
      canvasElement.querySelectorAll(".notion-form-row")
    ).toHaveLength(5);

    await userEvent.click(
      canvas.getByRole("button", { name: READING_LOG_ROW })
    );
    const next = await canvas.findByRole("group", { name: CHIP_GROUP });
    await waitFor(() =>
      expect(
        within(next)
          .getAllByRole("button")
          .map((chip) => chip.textContent)
      ).toEqual(["レシピ", "メモ", "読書ログ"])
    );
    const selected = within(next).getByRole("button", {
      name: READING_LOG_CHIP,
      pressed: true,
    });
    await waitFor(() => expect(selected).toHaveFocus());
  },
};

export const SingleForm: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [{ ...destination(1, "Web Clips"), icon: EXTERNAL_ICON }],
      lastFormIndex: 0,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const headingQuery = {
      level: 1,
      name: "Web Clips",
    };
    const heading = await waitFor(() => {
      const visible = canvas.getByRole("heading", headingQuery);
      expect(visible.getBoundingClientRect().width).toBeGreaterThan(1);
      return visible;
    });
    await expect(heading).toBeVisible();
    const image = await waitFor(() =>
      required(
        heading.querySelector<HTMLImageElement>(`img${ICON_SELECTOR}`),
        "destination heading image"
      )
    );
    await waitFor(() => expect(image.naturalWidth).toBeGreaterThan(0));
    await expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    await expect(
      canvas.queryByRole("group", { name: CHIP_GROUP })
    ).not.toBeInTheDocument();
    await expect(
      canvas.queryByRole("button", { name: OTHER })
    ).not.toBeInTheDocument();
    await expect(canvas.queryByText("保存先")).not.toBeInTheDocument();
    const switchDestination = canvas.getByRole("button", {
      name: "保存先を切り替え",
    });
    await expect(switchDestination).toBeVisible();
    await userEvent.click(switchDestination);
    const row = await canvas.findByRole("button", { name: WEB_CLIPS_ROW });
    await expect(row.querySelector(ICON_SELECTOR)).not.toBeInTheDocument();
    await userEvent.click(row);
    await waitFor(() =>
      expect(canvas.getByRole("heading", headingQuery)).toHaveFocus()
    );
  },
};
