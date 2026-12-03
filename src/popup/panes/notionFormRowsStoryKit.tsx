import { useLayoutEffect } from "react";
import { expect, fn, userEvent, within } from "storybook/test";
import { TabsPanel, TabsRoot } from "@/components/shared/Tabs";
import {
  PopupContent,
  PopupContentBody,
  PopupContentHeader,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { Sidebar } from "@/popup/components/Sidebar";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";

const EDIT_WEB_CLIPS = /^「Web Clips · .*」を編集$/u;
export const AA_CONTRAST = 4.5;
const SINGLE_LINE_MAX_HEIGHT = 32;

export const optionsViewports = {
  optionsNarrow: {
    name: "Options 480×800",
    styles: { height: "800px", width: "480px" },
  },
  optionsTight: {
    name: "Options 724×800",
    styles: { height: "800px", width: "724px" },
  },
  optionsWide: {
    name: "Options 1280×800",
    styles: { height: "800px", width: "1280px" },
  },
  popupSize: {
    name: "Popup 800×600",
    styles: { height: "600px", width: "800px" },
  },
};

export function OptionsSurface(
  props: React.ComponentProps<typeof NotionOptionsPane>
): React.JSX.Element {
  useLayoutEffect(() => {
    document.body.classList.add("is-options");
    return () => document.body.classList.remove("is-options");
  }, []);
  return (
    <TabsRoot value="pane-notion">
      <PopupShell>
        <PopupContent>
          <PopupContentHeader>
            <h1 className="content-title">Notion</h1>
          </PopupContentHeader>
          <PopupContentBody>
            <TabsPanel value="pane-notion">
              <NotionOptionsPane {...props} />
            </TabsPanel>
          </PopupContentBody>
        </PopupContent>
        <Sidebar onOpenOptions={fn()} surface="options" />
      </PopupShell>
    </TabsRoot>
  );
}

type Canvas = ReturnType<typeof within>;

export async function openEditor(canvas: Canvas): Promise<void> {
  await userEvent.click(
    await canvas.findByRole("button", { name: EDIT_WEB_CLIPS })
  );
  await canvas.findByRole("group", { name: "フィールド" });
}

export function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Missing: ${what}`);
  }
  return value;
}

export function summaries(group: HTMLElement): HTMLElement[] {
  return [...group.querySelectorAll<HTMLElement>(".notion-row-summary")];
}

export function part(summary: HTMLElement, className: string): HTMLElement {
  return required(
    summary.querySelector<HTMLElement>(`.${className}`),
    className
  );
}

function nameCell(summary: HTMLElement): HTMLElement {
  return required(
    summary.querySelector<HTMLElement>(
      ".notion-row-name, .notion-row-name-editor"
    ),
    "name cell"
  );
}

export function rowNamed(group: HTMLElement, name: string): HTMLElement {
  return required(
    summaries(group).find((summary) => nameCell(summary).textContent === name),
    name
  );
}

export function rowOf(group: HTMLElement, name: string): HTMLElement {
  const toggle = within(group).getByRole("button", {
    name: `「${name}」の編集欄`,
  });
  return required(
    toggle.closest<HTMLElement>(".notion-row-summary"),
    `${name} summary`
  );
}

export function distinct(values: number[]): number[] {
  return [...new Set(values.map((value) => Math.round(value)))];
}

function paint(layers: string[]): number[] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = required(canvas.getContext("2d"), "2d context");
  for (const layer of ["#fff", ...layers]) {
    context.fillStyle = layer;
    context.fillRect(0, 0, 1, 1);
  }
  return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}

function luminance(rgb: number[]): number {
  const [red, green, blue] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(element: HTMLElement): number {
  const backgrounds: string[] = [];
  for (
    let node: HTMLElement | null = element;
    node;
    node = node.parentElement
  ) {
    backgrounds.unshift(getComputedStyle(node).backgroundColor);
  }
  const back = luminance(paint(backgrounds));
  const fore = luminance(
    paint([...backgrounds, getComputedStyle(element).color])
  );
  return (Math.max(back, fore) + 0.05) / (Math.min(back, fore) + 0.05);
}

export async function expectSingleLineRows(group: HTMLElement): Promise<void> {
  const rows = summaries(group);
  await expect(
    Math.max(...rows.map((row) => row.getBoundingClientRect().height))
  ).toBeLessThanOrEqual(SINGLE_LINE_MAX_HEIGHT);
  const names = rows.map((row) => nameCell(row).getBoundingClientRect());
  await expect(distinct(names.map(({ left }) => left))).toHaveLength(1);
  await expect(distinct(names.map(({ width }) => width))).toHaveLength(1);
  await expect(
    distinct(
      rows
        .filter((row) => row.querySelector(".notion-row-chips"))
        .map(
          (row) => part(row, "notion-row-chips").getBoundingClientRect().left
        )
    )
  ).toHaveLength(1);
}

export async function expectReadable(samples: HTMLElement[]): Promise<void> {
  await expect(
    samples
      .filter((sample) => contrast(sample) < AA_CONTRAST)
      .map((sample) => sample.className)
  ).toEqual([]);
}
