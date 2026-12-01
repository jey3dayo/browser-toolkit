import type { NotionError } from "@/schemas/notion";
import { debugLog } from "@/utils/debug_log";
import { NOOP } from "@/utils/ignore_rejection";

export type DiscoveryDiagnostic =
  | {
      page: number;
      reason: "search-invalid-response" | "search-invalid-cursor";
    }
  | {
      errorKind: NotionError["kind"];
      page: number;
      reason: "search-request-failed";
      status?: number;
    }
  | (DiscoveryCandidate &
      (
        | {
            errorKind: NotionError["kind"];
            reason: "database-request-failed";
            status?: number;
          }
        | { collisionCount: number; reason: "display-name-collision" }
        | { parentType: string; reason: "parent-label-unresolved" }
        | {
            reason:
              | "database-id-mismatch"
              | "database-in-trash"
              | "database-invalid-response"
              | "database-title-empty"
              | "source-missing-from-database";
          }
      ))
  | (Partial<DiscoveryCandidate> & {
      dataSourceId: string;
      page: number;
      reason:
        | "search-source-in-trash"
        | "search-source-trash-status-missing"
        | "search-source-parent-invalid";
    });

type DiscoveryCandidate = {
  databaseId: string;
  databaseName?: string;
  dataSourceId?: string;
  searchSourceName?: string;
};

export type RecordDiscoveryDiagnostic = (entry: DiscoveryDiagnostic) => void;

export async function isDiscoveryDebugEnabled(): Promise<boolean> {
  try {
    const { debugMode } =
      (await globalThis.chrome?.storage?.local?.get(["debugMode"])) ?? {};
    return debugMode === true;
  } catch {
    return false;
  }
}

const NOTION_SECRET_IN_LABEL =
  /\b(?:bearer\s+[^\s,;]+|(?:secret|ntn)_[\w-]+)/giu;

function redactDiagnosticText(token: string, value: string): string {
  const redacted = token ? value.replaceAll(token, "[REDACTED]") : value;
  return redacted.replace(NOTION_SECRET_IN_LABEL, "[REDACTED]");
}

export async function logDiscoveryDiagnostics(
  token: string,
  entries: readonly DiscoveryDiagnostic[],
  searchedSourceCount: number,
  optionCount: number
): Promise<void> {
  const counts: Partial<Record<DiscoveryDiagnostic["reason"], number>> = {};
  for (const { reason } of entries) {
    counts[reason] = (counts[reason] ?? 0) + 1;
  }
  const diagnostics = entries.map((entry) =>
    Object.fromEntries(
      Object.entries(entry).map(([key, value]) => [
        key,
        typeof value === "string" && key !== "reason" && key !== "errorKind"
          ? redactDiagnosticText(token, value)
          : value,
      ])
    )
  );
  await debugLog("notion-destinations", "discovery summary", {
    counts,
    diagnostics,
    optionCount,
    searchedSourceCount,
  }).catch(NOOP);
}
