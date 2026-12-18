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
  distinct,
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
const ICON = ".notion-destination-icon";
const PIN = {
  emoji: "📌",
  type: "emoji",
} satisfies NotionDatabaseOption["icon"];
const WIDE_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 16"><rect width="48" height="16" fill="#0a7e8c"/><path d="M4 8l4 4 8-8" fill="none" stroke="#fff" stroke-width="3"/></svg>'
)}`;
const LOADED_ICON = {
  type: "external",
  url: WIDE_IMAGE,
} satisfies NotionDatabaseOption["icon"];
const FAILED_ICON = {
  type: "external",
  url: "data:image/png;base64,AAAA",
} satisfies NotionDatabaseOption["icon"];
const PENDING_URL = "https://icons.example.test/pending.png";
const PENDING_ICON = {
  type: "external",
  url: PENDING_URL,
} satisfies NotionDatabaseOption["icon"];

function holdPendingImages(): () => void {
  const original = Element.prototype.setAttribute;
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLImageElement.prototype,
    "src"
  );
  Element.prototype.setAttribute = function setAttribute(
    this: Element,
    name: string,
    value: string
  ) {
    if (
      this instanceof HTMLImageElement &&
      name === "src" &&
      value === PENDING_URL
    ) {
      return;
    }
    original.call(this, name, value);
  };
  if (descriptor?.set) {
    const assign = descriptor.set;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...descriptor,
      set(value: string) {
        if (value !== PENDING_URL) {
          assign.call(this, value);
        }
      },
    });
  }
  return () => {
    Element.prototype.setAttribute = original;
    if (descriptor) {
      Object.defineProperty(HTMLImageElement.prototype, "src", descriptor);
    }
  };
}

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

export const LongNames: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [
        { ...destination(1, LONG_NAME), icon: PIN },
        destination(2, `${LONG_NAME}（予備）`),
        destination(3, "Web Clips"),
      ],
      lastFormIndex: 0,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = await canvas.findByRole("group", { name: CHIP_GROUP });
    const row = group.closest<HTMLElement>(".notion-destination-chips");
    const chips = within(group).getAllByRole("button");
    const icon = required(chips[0].querySelector(ICON), "destination emoji");
    await expect(icon).toHaveTextContent(PIN.emoji);
    await expect(icon).toHaveAttribute("aria-hidden", "true");
    await expect(icon).toBe(chips[0].firstChild);
    await expect(chips[0]).toHaveAccessibleName(
      `${LONG_NAME} · リンクのみ · タイトルに元 URL`
    );
    await expect(chips[1].querySelector(ICON)).not.toBeInTheDocument();
    await expect(
      canvas.getByRole("heading", { level: 1 }).querySelector(ICON)
    ).not.toBeInTheDocument();
    const chipHeight = chips[0].getBoundingClientRect().height;
    await expect(chipHeight).toBe(30);
    await expect(icon.getBoundingClientRect().width).toBe(15);
    await expect(icon.getBoundingClientRect().height).toBe(15);
    await expect(getComputedStyle(icon).overflow).toBe("visible");
    await expect(chips[1].getBoundingClientRect().height).toBe(chipHeight);
    await expect(chips[0]).toHaveAttribute(
      "aria-label",
      expect.stringContaining(LONG_NAME)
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
    const otherButton = canvas.getByRole("button", { name: OTHER });
    const other = otherButton.getBoundingClientRect();
    await expect(other.top).toBeGreaterThanOrEqual(first.bottom);
    await expect(gear.top).toBeLessThan(first.bottom);
    await expect(gear.bottom).toBeGreaterThan(first.top);
    await expect(gear.right).toBeLessThanOrEqual(rowRight);

    const positions = () =>
      [...within(group).getAllByRole("button"), otherButton].map((button) => {
        const { top, width } = button.getBoundingClientRect();
        return { top, width };
      });
    const beforeSelection = positions();
    chips[0].focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(chips[1]).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() =>
      expect(chips[1]).toHaveAttribute("aria-pressed", "true")
    );
    await expect(positions()).toEqual(beforeSelection);
  },
};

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
    const label = chips[0]?.querySelector(".notion-destination-chip-label");
    const keep = chips[0]?.querySelector(".notion-destination-chip-keep");
    if (!(label && keep)) {
      throw new Error("chip parts missing");
    }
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

function headingNameRange(heading: HTMLElement): Range {
  const range = heading.ownerDocument.createRange();
  range.selectNode(required(heading.lastChild, "destination name text"));
  return range;
}

function verticalCenter({ top, height }: DOMRect): number {
  return top + height / 2;
}

export const SingleForm: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [{ ...destination(1, "Web Clips"), icon: PIN }],
      lastFormIndex: 0,
    })
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heading = await canvas.findByRole("heading", {
      level: 1,
      name: "Web Clips",
    });
    await expect(heading).toBeVisible();
    await expect(heading.getBoundingClientRect().width).toBeGreaterThan(1);
    const icon = required(
      heading.querySelector<HTMLElement>(ICON),
      "destination heading emoji"
    );
    await expect(icon).toHaveTextContent(PIN.emoji);
    await expect(icon).toHaveAttribute("aria-hidden", "true");
    const iconSlot = required(
      icon.parentElement,
      "destination heading emoji slot"
    );
    await expect(iconSlot).toBe(heading.firstElementChild);
    await expect(heading).toHaveAccessibleName("Web Clips");
    const nameBounds = headingNameRange(heading).getBoundingClientRect();
    await expect(
      Math.abs(
        verticalCenter(nameBounds) -
          verticalCenter(icon.getBoundingClientRect())
      )
    ).toBeLessThanOrEqual(1);
    const headingHeight = heading.getBoundingClientRect().height;
    iconSlot.style.display = "none";
    const textHeight = heading.getBoundingClientRect().height;
    iconSlot.style.removeProperty("display");
    await expect(headingHeight).toBe(textHeight);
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
    await expect(row.querySelector(ICON)).not.toBeInTheDocument();
    await userEvent.click(row);
    const reopened = await canvas.findByRole("heading", {
      level: 1,
      name: "Web Clips",
    });
    await waitFor(() => expect(reopened).toHaveFocus());
  },
};

export const WrappedHeading: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [{ ...destination(1, LONG_NAME), icon: PIN }],
      lastFormIndex: 0,
    })
  ),
  play: async ({ canvasElement }) => {
    const heading = await within(canvasElement).findByRole("heading", {
      level: 1,
      name: LONG_NAME,
    });
    heading.style.maxInlineSize = "200px";
    const lines = headingNameRange(heading).getClientRects();
    await expect(lines.length).toBeGreaterThan(1);
    const firstLine = required(lines[0], "first destination name line");
    const icon = required(heading.querySelector(ICON), "destination emoji");
    await expect(
      Math.abs(
        verticalCenter(firstLine) - verticalCenter(icon.getBoundingClientRect())
      )
    ).toBeLessThanOrEqual(2);
  },
};

async function expectFrame(
  icon: HTMLElement,
  state: "failed" | "loaded" | "loading"
): Promise<void> {
  await waitFor(() => expect(icon).toHaveAttribute("data-state", state));
  const { height, width } = icon.getBoundingClientRect();
  await expect(width).toBeGreaterThan(0);
  await expect(width).toBe(height);
  await expect(icon).toHaveAttribute("aria-hidden", "true");
}

function expectHalfChip(icon: HTMLElement, chip: HTMLElement): Promise<void> {
  return expect(icon.getBoundingClientRect().height).toBe(
    chip.getBoundingClientRect().height / 2
  );
}

async function chipsOf(canvasElement: HTMLElement): Promise<HTMLElement[]> {
  const group = await within(canvasElement).findByRole("group", {
    name: CHIP_GROUP,
  });
  return within(group).getAllByRole("button");
}

function iconOf(chip: HTMLElement): HTMLElement | null {
  return chip.querySelector<HTMLElement>(ICON);
}

function chipSizes(chips: HTMLElement[]): {
  heights: number[];
  widths: number[];
} {
  const rects = chips.map((chip) => chip.getBoundingClientRect());
  return {
    heights: rects.map(({ height }) => height),
    widths: rects.map(({ width }) => width),
  };
}

export const ExternalIconStates: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [
        { ...destination(1, "完了表示"), icon: LOADED_ICON },
        { ...destination(2, "失敗表示"), icon: FAILED_ICON },
        { ...destination(3, "待機表示"), icon: PENDING_ICON },
      ],
      lastFormIndex: 0,
    })
  ),
  beforeEach: holdPendingImages,
  play: async ({ canvasElement }) => {
    const chips = await chipsOf(canvasElement);
    const [loaded, failed, pending] = chips.map((chip) =>
      required(iconOf(chip), "external icon")
    );
    await expectFrame(loaded, "loaded");
    await expectFrame(failed, "failed");
    await expectFrame(pending, "loading");
    const { heights, widths } = chipSizes(chips);
    await expect(distinct(widths)).toHaveLength(1);
    await expect(distinct(heights)).toHaveLength(1);
    await expectHalfChip(loaded, chips[0]);
    await expectHalfChip(failed, chips[1]);
    await expectHalfChip(pending, chips[2]);
    const image = required(loaded.querySelector("img"), "loaded image");
    await expect(getComputedStyle(image).objectFit).toBe("contain");
    const bounds = image.getBoundingClientRect();
    const frame = loaded.getBoundingClientRect();
    await expect(bounds.width).toBeLessThanOrEqual(frame.width);
    await expect(bounds.height).toBeLessThanOrEqual(frame.height);
    await expect(failed.querySelector("img")).toBeNull();
    await expect(pending.querySelector("img")).toHaveAttribute(
      "referrerpolicy",
      "no-referrer"
    );
    await expect(getComputedStyle(pending).backgroundColor).not.toBe(
      getComputedStyle(failed).backgroundColor
    );
    await expect(getComputedStyle(pending).borderStyle).toBe("none");
    await expect(getComputedStyle(loaded).borderStyle).toBe("none");
    await expect(getComputedStyle(failed).borderStyle).toBe("dashed");
  },
};

export const ExternalIconStatesDark: Story = {
  ...ExternalIconStates,
  globals: { theme: "dark" },
};

export const ExternalIconBaselines: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [
        { ...destination(1, "絵文字表"), icon: PIN },
        { ...destination(2, "待機表示"), icon: PENDING_ICON },
        destination(3, "無し表示"),
      ],
      lastFormIndex: 1,
    })
  ),
  beforeEach: holdPendingImages,
  play: async ({ canvasElement }) => {
    const chips = await chipsOf(canvasElement);
    const named = (text: string) =>
      required(
        chips.find((chip) => chip.textContent?.includes(text)),
        text
      );
    const emoji = named("絵文字表");
    const pending = named("待機表示");
    const none = named("無し表示");
    await expectFrame(required(iconOf(pending), "pending icon"), "loading");
    const emojiFrame = required(iconOf(emoji), "emoji icon");
    await expectHalfChip(emojiFrame, emoji);
    await expect(emojiFrame.getBoundingClientRect().width).toBe(
      required(iconOf(pending), "pending icon").getBoundingClientRect().width
    );
    await expect(iconOf(none)).toBeNull();
    const { heights, widths } = chipSizes([emoji, pending, none]);
    await expect(distinct(widths.slice(0, 2))).toHaveLength(1);
    await expect(widths[2]).toBeLessThan(widths[0]);
    await expect(distinct(heights)).toHaveLength(1);
  },
};

export const ExternalIconBaselinesDark: Story = {
  ...ExternalIconBaselines,
  globals: { theme: "dark" },
};

export const ExternalIconHeading: Story = {
  args: storyArgs(
    createChipRuntime({
      destinations: [{ ...destination(1, "Web Clips"), icon: PENDING_ICON }],
      lastFormIndex: 0,
    })
  ),
  beforeEach: holdPendingImages,
  play: async ({ canvasElement }) => {
    const heading = await within(canvasElement).findByRole("heading", {
      level: 1,
      name: "Web Clips",
    });
    const icon = required(heading.querySelector<HTMLElement>(ICON), "icon");
    await expectFrame(icon, "loading");
    const iconSlot = required(icon.parentElement, "icon slot");
    const headingHeight = heading.getBoundingClientRect().height;
    iconSlot.style.display = "none";
    const textHeight = heading.getBoundingClientRect().height;
    iconSlot.style.removeProperty("display");
    await expect(headingHeight).toBe(textHeight);
  },
};
