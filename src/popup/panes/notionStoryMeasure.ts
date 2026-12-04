export const CONTRAST_AA = 4.5;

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
  const text = paint([...backgrounds, getComputedStyle(element).color]);
  const base = paint(backgrounds);
  const opacity = opacityOf(element);
  const fore = luminance(
    text.map(
      (channel, index) => base[index] + (channel - base[index]) * opacity
    )
  );
  return (Math.max(back, fore) + 0.05) / (Math.min(back, fore) + 0.05);
}
