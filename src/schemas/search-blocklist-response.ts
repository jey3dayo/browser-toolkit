import type { Result } from "@praha/byethrow";
import { custom, string } from "valibot";
import { isResultType } from "@/schemas/result";
import { isSearchBlocklistRuleList } from "@/search-blocklist/rules";
import type { SearchBlocklistRule } from "@/search-blocklist/types";
import { isRecord } from "@/utils/guards";

type MutationPayload = {
  rules: SearchBlocklistRule[];
  revision: number;
  skippedCount: number;
};

const MutationPayloadSchema = custom<MutationPayload>(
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
): value is Result.Result<MutationPayload, string> {
  return isResultType(value, MutationPayloadSchema, string());
}
