import type { NotionError } from "@/schemas/notion";
import { debugLog } from "@/utils/debug_log";
import { ignoreRejection } from "@/utils/ignore_rejection";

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
        | {
            parentType:
              | "page_id"
              | "block_id"
              | "database_id"
              | "data_source_id"
              | "unknown";
            reason: "parent-label-unresolved";
          }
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
  dataSourceId?: string;
};

export type RecordDiscoveryDiagnostic = (entry: DiscoveryDiagnostic) => void;

const MAX_DIAGNOSTIC_BYTES = 16 * 1024;

let readDebugMode = (): boolean | undefined => undefined;

export function initializeDiscoveryDebugMode(): void {
  let enabled: boolean | undefined;
  let observedChange = false;
  readDebugMode = () => enabled;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && "debugMode" in changes) {
      observedChange = true;
      enabled = changes.debugMode?.newValue === true;
    }
  });
  ignoreRejection(
    (async () => {
      const stored = await chrome.storage.local.get(["debugMode"]);
      if (!observedChange) {
        enabled = stored?.debugMode === true;
      }
    })(),
    "Notion discovery debug mode"
  );
}

export function createDiscoveryDiagnostics() {
  if (readDebugMode() === false) {
    return;
  }
  const entries: DiscoveryDiagnostic[] = [];
  const searchExclusions = new Map<string, DiscoveryDiagnostic>();
  return {
    log(sources: ReadonlyMap<string, unknown>, optionCount: number): void {
      if (readDebugMode() !== true) {
        return;
      }
      for (const [id, entry] of searchExclusions) {
        if (!sources.has(id)) {
          entries.push(entry);
        }
      }
      const counts: Partial<Record<DiscoveryDiagnostic["reason"], number>> = {};
      const diagnostics: DiscoveryDiagnostic[] = [];
      const encoder = new TextEncoder();
      let bytes = 2;
      for (const entry of entries) {
        counts[entry.reason] = (counts[entry.reason] ?? 0) + 1;
        const entryBytes = encoder.encode(JSON.stringify(entry)).length;
        const separatorBytes = diagnostics.length === 0 ? 0 : 1;
        if (bytes + separatorBytes + entryBytes <= MAX_DIAGNOSTIC_BYTES) {
          diagnostics.push(entry);
          bytes += separatorBytes + entryBytes;
        }
      }
      ignoreRejection(
        debugLog(
          "notion-destinations",
          "discovery summary",
          {
            counts,
            diagnostics,
            omittedDiagnosticCount: entries.length - diagnostics.length,
            optionCount,
            searchedSourceCount: sources.size,
          },
          "debug",
          () => readDebugMode() === true
        ),
        "Notion discovery diagnostics"
      );
    },
    record(entry: DiscoveryDiagnostic): void {
      if ("page" in entry && "dataSourceId" in entry) {
        if (!searchExclusions.has(entry.dataSourceId)) {
          searchExclusions.set(entry.dataSourceId, entry);
        }
      } else {
        entries.push(entry);
      }
    },
  };
}
