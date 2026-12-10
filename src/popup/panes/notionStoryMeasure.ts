import { userEvent } from "storybook/test";

export const CONTRAST_AA = 4.5;
const MAX_TABS = 12;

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

function opacityOf(element: HTMLElement): number {
  let opacity = 1;
  for (
    let node: HTMLElement | null = element;
    node;
    node = node.parentElement
  ) {
    opacity *= Number(getComputedStyle(node).opacity);
  }
  return opacity;
}

function contrastAgainst(
  start: HTMLElement | null,
  color: string,
  opacity: number
): number {
  const backgrounds: string[] = [];
  for (let node = start; node; node = node.parentElement) {
    backgrounds.unshift(getComputedStyle(node).backgroundColor);
  }
  const base = paint(backgrounds);
  const back = luminance(base);
  const text = paint([...backgrounds, color]);
  const fore = luminance(
    text.map(
      (channel, index) => base[index] + (channel - base[index]) * opacity
    )
  );
  return (Math.max(back, fore) + 0.05) / (Math.min(back, fore) + 0.05);
}

export function contrast(element: HTMLElement): number {
  return contrastAgainst(
    element,
    getComputedStyle(element).color,
    opacityOf(element)
  );
}

export function outlineContrast(element: HTMLElement): number {
  return contrastAgainst(
    element.parentElement,
    getComputedStyle(element).outlineColor,
    opacityOf(element)
  );
}

export function lineLengths(element: HTMLElement): number[] {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const lines: { top: number; count: number }[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!(node instanceof Text)) {
      continue;
    }
    let offset = 0;
    for (const character of node.data) {
      const end = offset + character.length;
      if (character.trim() !== "") {
        const range = document.createRange();
        range.setStart(node, offset);
        range.setEnd(node, end);
        const top = Math.round(range.getBoundingClientRect().top);
        const line = lines.find((entry) => Math.abs(entry.top - top) < 3);
        if (line) {
          line.count += 1;
        } else {
          lines.push({ count: 1, top });
        }
      }
      offset = end;
    }
  }
  return lines.sort((a, b) => a.top - b.top).map(({ count }) => count);
}

export function textLeft(element: HTMLElement): number {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().left;
}

export function clipLeft(element: HTMLElement): number {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (getComputedStyle(node).overflowX !== "visible") {
      return node.getBoundingClientRect().left;
    }
  }
  return 0;
}

export function focusRingLeft(element: HTMLElement): number {
  const style = getComputedStyle(element);
  return (
    element.getBoundingClientRect().left -
    Number.parseFloat(style.outlineOffset) -
    Number.parseFloat(style.outlineWidth)
  );
}

export async function tabTo(
  target: HTMLElement,
  remaining = MAX_TABS
): Promise<void> {
  if (target.ownerDocument.activeElement === target || remaining === 0) {
    return;
  }
  await userEvent.tab();
  await tabTo(target, remaining - 1);
}
