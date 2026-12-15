import { is, literal, object, optional, string, union, variant } from "valibot";
import { AI_TOKEN_MISSING } from "@/ai/error-kind";
import type {
  RunContextActionResponse,
  SummarizeEventResponse,
} from "@/background/types";
import { ExtractedEventSchema } from "@/schemas/extracted_event";

const SummarySourceSchema = union([literal("selection"), literal("page")]);

const TextPayloadSchema = object({
  resultType: literal("text"),
  source: SummarySourceSchema,
  text: string(),
});

const EventPayloadSchema = object({
  eventText: string(),
  resultType: literal("event"),
  source: SummarySourceSchema,
});

const AiFailureSchema = object({
  error: string(),
  errorKind: optional(literal(AI_TOKEN_MISSING)),
  type: literal("Failure"),
});

const RunContextActionResponseSchema = variant("type", [
  object({
    type: literal("Success"),
    value: union([TextPayloadSchema, EventPayloadSchema]),
  }),
  AiFailureSchema,
]);

const SummarizeEventResponseSchema = variant("type", [
  object({
    type: literal("Success"),
    value: object({
      calendarError: optional(string()),
      calendarUrl: optional(string()),
      event: ExtractedEventSchema,
      eventText: string(),
    }),
  }),
  AiFailureSchema,
]);

const LegacySummarizeEventFailureSchema = object({
  error: string(),
  ok: literal(false),
});

export function isRunContextActionResponse(
  value: unknown
): value is RunContextActionResponse {
  return is(RunContextActionResponseSchema, value);
}

export function isSummarizeEventResponse(
  value: unknown
): value is SummarizeEventResponse {
  return is(SummarizeEventResponseSchema, value);
}

export function isLegacySummarizeEventFailure(
  value: unknown
): value is { ok: false; error: string } {
  return is(LegacySummarizeEventFailureSchema, value);
}
