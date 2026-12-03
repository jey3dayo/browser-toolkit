import "@/styles/tokens/primitives.css";
import "@/styles/tokens/semantic.css";
import "@/styles/base.css";
import "@/styles/layout.css";
import "@/styles/utilities.css";
import "@/styles/tokens/components.css";

import { useLayoutEffect } from "react";
import { expect, fn, userEvent, type within } from "storybook/test";
import { TabsPanel, TabsRoot } from "@/components/shared/Tabs";
import {
  PopupContent,
  PopupContentBody,
  PopupContentHeader,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { Sidebar } from "@/popup/components/Sidebar";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import type { PopupRuntime } from "@/popup/runtime";

const EDIT_FORM = /^「.+」を編集$/u;

const AA_CONTRAST = 4.5;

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

export function optionsStoryArgs(
  runtime: PopupRuntime
): React.ComponentProps<typeof NotionOptionsPane> {
  return {
    focusRequest: null,
    navigate: fn(),
    navigationGuard: { current: null },
    notify: { error: fn(), info: fn(), success: fn() },
    runtime,
  };
}

export function OptionsSurface(
  props: React.ComponentProps<typeof NotionOptionsPane>
): React.JSX.Element {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousLang = root.lang;
    root.lang = "ja";
    document.body.classList.add("is-options");
    return () => {
      root.lang = previousLang;
      document.body.classList.remove("is-options");
    };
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

export type Canvas = ReturnType<typeof within>;

export async function openEditor(canvas: Canvas): Promise<void> {
  await userEvent.click(await canvas.findByRole("button", { name: EDIT_FORM }));
  await canvas.findByRole("group", { name: "フィールド" });
}

export function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Missing: ${what}`);
  }
  return value;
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

export async function expectReadable(samples: HTMLElement[]): Promise<void> {
  await expect(
    samples
      .filter((sample) => contrast(sample) < AA_CONTRAST)
      .map((sample) => sample.className)
  ).toEqual([]);
}
