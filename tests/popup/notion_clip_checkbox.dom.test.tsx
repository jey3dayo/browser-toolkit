import { Result } from "@praha/byethrow";
import { act } from "react";
import { describe, expect, it } from "vitest";
import type { NotionForm } from "@/schemas/notion";
import { flush } from "../helpers/async";
import {
  CHOOSE_ARTICLES,
  click,
  clickSave,
  dom,
  FORM,
  getInput,
  PAGE,
  pageCreates,
  registerNotionPaneFixture,
  render,
  SOURCE_A,
  schema,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const PINNED = { id: "pinned", name: "ピン留め", type: "checkbox" } as const;

function formWith(value: boolean | undefined): NotionForm {
  return {
    ...FORM,
    defaults:
      value === undefined
        ? FORM.defaults
        : [
            ...FORM.defaults,
            { propertyId: PINNED.id, type: "checkbox", value },
          ],
    fieldSources: [
      { propertyId: PINNED.id, source: "fixed", type: "checkbox" },
    ],
  };
}

async function openClip(form: NotionForm) {
  const clip = testRuntime({
    forms: [form],
    respond: (request) =>
      request.action === "notionGetDatabaseSchema"
        ? Result.succeed(schema(SOURCE_A, [PINNED]))
        : Result.succeed(PAGE),
  });
  await render(clip.runtime);
  await click(CHOOSE_ARTICLES);
  return clip;
}

async function toggle() {
  await act(async () => {
    getInput("ピン留め").click();
    await flush(dom.window);
  });
}

function savedValues(clip: Awaited<ReturnType<typeof openClip>>) {
  return pageCreates(clip.requests).map(({ values }) => values);
}

describe("Notion clip checkbox", () => {
  it("does not write a checkbox that was never checked", async () => {
    const clip = await openClip(formWith(undefined));
    await clickSave();
    expect(savedValues(clip)).toEqual([[]]);
  });

  it("writes true once the checkbox is checked", async () => {
    const clip = await openClip(formWith(undefined));
    await toggle();
    await clickSave();
    expect(savedValues(clip)).toEqual([
      [{ propertyId: "pinned", type: "checkbox", value: true }],
    ]);
  });

  it("does not write a checkbox that was checked and unchecked again", async () => {
    const clip = await openClip(formWith(undefined));
    await toggle();
    await toggle();
    await clickSave();
    expect(savedValues(clip)).toEqual([[]]);
  });

  it("does not write a checkbox the form fixes to off", async () => {
    const clip = await openClip(formWith(false));
    expect(getInput("ピン留め").checked).toBe(false);
    await clickSave();
    expect(savedValues(clip)).toEqual([[]]);
  });

  it("writes true when a form-fixed off checkbox is checked", async () => {
    const clip = await openClip(formWith(false));
    await toggle();
    await clickSave();
    expect(savedValues(clip)).toEqual([
      [{ propertyId: "pinned", type: "checkbox", value: true }],
    ]);
  });

  it("does not write a form-fixed on checkbox that was unchecked", async () => {
    const clip = await openClip(formWith(true));
    await toggle();
    expect(getInput("ピン留め").checked).toBe(false);
    await clickSave();
    expect(savedValues(clip)).toEqual([[]]);
  });

  it("keeps a checkbox the form fixes to on", async () => {
    const clip = await openClip(formWith(true));
    expect(getInput("ピン留め").checked).toBe(true);
    await clickSave();
    expect(savedValues(clip)).toEqual([
      [{ propertyId: "pinned", type: "checkbox", value: true }],
    ]);
  });

  it("offers no way to reset a checkbox to unspecified", async () => {
    await openClip(formWith(true));
    const labels = [...dom.window.document.querySelectorAll("button")].map(
      (button) => button.textContent?.trim()
    );
    expect(labels).not.toContain("未指定に戻す");
  });
});
