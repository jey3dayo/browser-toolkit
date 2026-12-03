import { expect, within } from "storybook/test";
import { distinct, required } from "./notionOptionsStorySurface";

const SINGLE_LINE_MAX_HEIGHT = 32;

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
