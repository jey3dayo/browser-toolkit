import type { Result } from "@praha/byethrow";
import { custom, string } from "valibot";
import { isResultType } from "@/schemas/result";
import { isSearchBlocklistRuleList } from "@/search-blocklist/rules";
import type { SearchBlocklistMutatePayload } from "@/search-blocklist/types";
import { isRecord } from "@/utils/guards";

const MutationPayloadSchema = custom<SearchBlocklistMutatePayload>(
  (value) =>
    isRecord(value) &&
    isSearchBlocklistRuleList(value.rules) &&
    typeof value.revision === "number" &&
    Number.isSafeInteger(value.revision) &&
    value.revision >= 0 &&
    typeof value.skippedCount === "number" &&
    Number.isSafeInteger(value.skippedCount) &&
    value.skippedCount >= 0
);

export function isSearchBlocklistMutationResponse(
  value: unknown
): value is Result.Result<SearchBlocklistMutatePayload, string> {
  return isResultType(value, MutationPayloadSchema, string());
}
