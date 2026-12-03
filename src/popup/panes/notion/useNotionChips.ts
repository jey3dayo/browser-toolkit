import { Result } from "@praha/byethrow";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import {
  destinationChipForms,
  visibleChipForms,
} from "@/popup/panes/notion/notionChipForms";
import { readNotionTab } from "@/popup/panes/notion/notionClipInput";
import type { LocalClipState } from "@/popup/panes/notion/notionClipState";
import { formsComparedWith } from "@/popup/panes/notion/notionDirectClip";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import {
  type NotionFormComparison,
  useNotionFormComparisons,
} from "@/popup/panes/notion/useNotionFormComparisons";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionForm, NotionResolvedDestination } from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";
import { notionSiteFormId, notionSiteHost } from "@/utils/notion_site_forms";

const NO_FORMS: readonly NotionForm[] = [];
const NO_OPTIONS: ReadonlyMap<string, NotionResolvedDestination> = new Map();

type Answers = {
  connection: string | null;
  options: ReadonlyMap<string, NotionResolvedDestination>;
  runtime: PopupRuntime;
};

function formsComparedWithAny(
  forms: readonly NotionForm[],
  seeds: readonly NotionForm[]
): NotionForm[] {
  const matched = new Set(
    seeds.flatMap((seed) => formsComparedWith(forms, seed).map(({ id }) => id))
  );
  return forms.filter(({ id }) => matched.has(id));
}

function useSiteHost(
  runtime: PopupRuntime,
  surface: PaneSurface,
  clipTabId: number | null,
  enabled: boolean
): string | null {
  const [host, setHost] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    readNotionTab(runtime, surface, clipTabId).then((tab) => {
      if (active) {
        setHost(tab.navigating ? null : (notionSiteHost(tab.url) ?? null));
      }
    });
    return () => {
      active = false;
    };
  }, [clipTabId, enabled, runtime, surface]);
  return host;
}

function withOptions(
  previous: Answers | null,
  scope: Omit<Answers, "options">,
  added: Iterable<NotionResolvedDestination>
): Answers {
  const kept =
    previous?.connection === scope.connection &&
    previous.runtime === scope.runtime
      ? previous.options
      : NO_OPTIONS;
  return {
    ...scope,
    options: new Map([
      ...kept,
      ...[...added].map(
        (option) => [notionDestinationId(option), option] as const
      ),
    ]),
  };
}

function useChipAnswers({
  base,
  connection,
  forms,
  runtime,
}: {
  base: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  connection: string | null;
  forms: readonly NotionForm[];
  runtime: PopupRuntime;
}) {
  const [answers, setAnswers] = useState<Answers | null>(null);
  const current =
    answers?.connection === connection && answers.runtime === runtime
      ? answers.options
      : NO_OPTIONS;
  const known = useRef(current);
  known.current = base ? new Map([...current, ...base]) : current;
  useEffect(() => {
    if (connection && base) {
      setAnswers((previous) =>
        withOptions(previous, { connection, runtime }, base.values())
      );
    }
  }, [base, connection, runtime]);
  useEffect(() => {
    if (!connection || forms.length === 0) {
      return;
    }
    let active = true;
    const wanted = new Map(
      forms
        .filter((form) => !known.current.has(notionDestinationId(form)))
        .map((form) => [
          notionDestinationId(form),
          { databaseId: form.databaseId, dataSourceId: form.dataSourceId },
        ])
    );
    if (wanted.size > 0) {
      sendNotionRequest(runtime, {
        action: "notionResolveDestinations",
        destinations: [...wanted.values()],
      }).then((result) => {
        if (active && Result.isSuccess(result)) {
          setAnswers((previous) =>
            withOptions(
              previous,
              { connection, runtime },
              result.value.filter((option) => option.label)
            )
          );
        }
      });
    }
    return () => {
      active = false;
    };
  }, [connection, forms, runtime]);
  return current;
}

function mergedOptions({
  answered,
  base,
  requested,
}: {
  answered: ReadonlyMap<string, NotionResolvedDestination>;
  base: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  requested: readonly NotionForm[] | null;
}): ReadonlyMap<string, NotionResolvedDestination> {
  if (!base) {
    return answered;
  }
  const covered = new Set((requested ?? []).map(notionDestinationId));
  return new Map([
    ...[...answered].filter(([pair]) => !covered.has(pair)),
    ...base,
  ]);
}

export function useNotionChips({
  baseComparisons,
  baseOptions,
  clipTabId,
  deciding,
  direct,
  form,
  loading,
  local,
  requested,
  resolvesAll,
  runtime,
  surface,
}: {
  baseComparisons: ReadonlyMap<string, NotionFormComparison>;
  baseOptions: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  clipTabId: number | null;
  deciding: boolean;
  direct: boolean;
  form: NotionForm | undefined;
  loading: boolean;
  local: LocalClipState;
  requested: readonly NotionForm[] | null;
  resolvesAll: boolean;
  runtime: PopupRuntime;
  surface: PaneSurface;
}) {
  const enabled = surface === "popup" && direct;
  const ready = local.status === "ready" ? local : undefined;
  const forms = ready?.forms ?? null;
  const connection = ready?.token ?? null;
  const host = useSiteHost(
    runtime,
    surface,
    clipTabId,
    enabled && Boolean(ready?.siteForms.length)
  );
  const lastFormId = ready?.lastFormId;
  const siteFormId = ready
    ? notionSiteFormId(ready.siteForms, host)
    : undefined;
  const seeds = useMemo(
    () =>
      enabled && forms
        ? destinationChipForms(forms, { lastFormId, siteFormId })
        : NO_FORMS,
    [enabled, forms, lastFormId, siteFormId]
  );
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!(deciding || loading)) {
      setOpened(true);
    }
  }, [deciding, loading]);
  const active = enabled && opened;
  const wanted = useMemo(
    () =>
      forms && active && !resolvesAll
        ? formsComparedWithAny(forms, seeds)
        : NO_FORMS,
    [active, forms, resolvesAll, seeds]
  );
  const answered = useChipAnswers({
    base: baseOptions,
    connection,
    forms: wanted,
    runtime,
  });
  const options = useMemo(
    () =>
      active
        ? mergedOptions({ answered, base: baseOptions, requested })
        : undefined,
    [active, answered, baseOptions, requested]
  );
  const { comparisons: chipComparisons } = useNotionFormComparisons(
    runtime,
    forms,
    resolvesAll ? undefined : options
  );
  const comparisons = resolvesAll ? baseComparisons : chipComparisons;
  const chips = visibleChipForms({
    chips: seeds,
    comparisons,
    enabled,
    forms: forms ?? NO_FORMS,
    options,
    selected: form,
  });
  return { chips, comparisons, options };
}
