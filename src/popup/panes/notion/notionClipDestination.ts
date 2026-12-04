import { formDestinationSummary } from "@/popup/panes/notion/destinationLabel";
import type { DestinationState } from "@/popup/panes/notion/NotionRecovery";
import type { ClipView } from "@/popup/panes/notion/notionClipState";
import type { LocalClipState } from "@/popup/panes/notion/useNotionClip";
import type { NotionFormComparison } from "@/popup/panes/notion/useNotionFormComparisons";
import type {
  NotionDatabaseOption,
  NotionError,
  NotionForm,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

type NotionSaveTarget = { assignment?: string };

export function clipDestinationState(
  local: LocalClipState,
  destination: NotionDatabaseOption | undefined,
  loading: boolean,
  failed: boolean
): DestinationState {
  if (destination) {
    return "resolved";
  }
  if (loading) {
    return "loading";
  }
  if (local.status === "ready" && !local.token) {
    return "token-missing";
  }
  return failed ? "failed" : "unavailable";
}

export function clipSaveTarget(
  form: NotionForm | undefined,
  destination: NotionDatabaseOption | undefined,
  local: LocalClipState,
  comparisons: ReadonlyMap<string, NotionFormComparison>
): NotionSaveTarget | undefined {
  if (!(form && destination)) {
    return undefined;
  }
  const sharesDestination =
    local.status === "ready" &&
    local.forms.some(
      (other) =>
        other.id !== form.id &&
        notionDestinationId(other) === notionDestinationId(form)
    );
  return {
    assignment: sharesDestination
      ? formDestinationSummary(undefined, form, comparisons.get(form.id)?.text)
      : undefined,
  };
}

export function settledFlags(
  held: ClipView | undefined,
  loading: boolean,
  error: NotionError | undefined
): [boolean, boolean] {
  return held ? [false, false] : [loading, Boolean(error)];
}
