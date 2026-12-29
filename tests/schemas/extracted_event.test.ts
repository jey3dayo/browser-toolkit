import { safeParse } from "valibot";
import { describe, expect, it } from "vite-plus/test";
import {
  EXTRACTED_EVENT_JSON_SCHEMA,
  ExtractedEventSchema,
} from "@/schemas/extracted_event";

// Anthropic へ送る JSON Schema は手書きなので、valibot 側とずれると
// モデルが返した値をローカル検証が弾いてイベント抽出が壊れる。同値性を固定する。
describe("EXTRACTED_EVENT_JSON_SCHEMA", () => {
  it("covers exactly the fields the valibot schema declares", () => {
    expect(Object.keys(EXTRACTED_EVENT_JSON_SCHEMA.properties).sort()).toEqual(
      Object.keys(ExtractedEventSchema.entries).sort()
    );
  });

  it("marks exactly the non-optional valibot entries as required", () => {
    const requiredByValibot = Object.entries(ExtractedEventSchema.entries)
      .filter(([, entry]) => entry.type !== "optional")
      .map(([key]) => key)
      .sort();

    expect([...EXTRACTED_EVENT_JSON_SCHEMA.required].sort()).toEqual(
      requiredByValibot
    );
  });

  it("describes the value types accepted from a calendar extraction", () => {
    const event: Record<string, unknown> = {
      allDay: true,
      description: "Team planning",
      end: "2026-12-21",
      location: "Meeting room",
      start: "2026-12-20",
      title: "Planning day",
    };
    expect(safeParse(ExtractedEventSchema, event).success).toBe(true);
    for (const [field, property] of Object.entries(
      EXTRACTED_EVENT_JSON_SCHEMA.properties
    )) {
      const value = event[field];
      expect(typeof value, field).toBe(property.type);
      const wrongType = typeof value === "boolean" ? "true" : true;
      expect(
        safeParse(ExtractedEventSchema, { ...event, [field]: wrongType })
          .success,
        field
      ).toBe(false);
    }
  });

  it("forbids extra properties so the model cannot invent fields", () => {
    expect(EXTRACTED_EVENT_JSON_SCHEMA.additionalProperties).toBe(false);
  });
});
