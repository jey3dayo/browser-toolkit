import { useLayoutEffect } from "react";
import { fn } from "storybook/test";
import { TabsPanel, TabsRoot } from "@/components/shared/Tabs";
import {
  PopupContent,
  PopupContentBody,
  PopupContentHeader,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { Sidebar } from "@/popup/components/Sidebar";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";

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

function paint(layers: string[]): number[] {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Missing: 2d context");
  }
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

export function contrast(element: HTMLElement): number {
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
