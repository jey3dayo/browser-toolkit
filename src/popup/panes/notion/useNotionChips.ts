import { Result } from "@praha/byethrow";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import {
  destinationChipForms,
  visibleChipForms,
} from "@/popup/panes/notion/notionChipForms";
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
  omitted: ReadonlySet<string>;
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

function scopeOf(
  previous: Answers | null,
  connection: string,
  runtime: PopupRuntime
): Answers {
  return previous?.connection === connection && previous.runtime === runtime
    ? previous
    : { connection, omitted: new Set(), options: new Map(), runtime };
}

function withChipAnswers(
  previous: Answers | null,
  { connection, runtime }: { connection: string; runtime: PopupRuntime },
  added: readonly NotionResolvedDestination[]
): Answers {
  const scope = scopeOf(previous, connection, runtime);
  return {
    ...scope,
    options: new Map([
      ...scope.options,
      ...added
        .filter((option) => !scope.omitted.has(notionDestinationId(option)))
        .map((option) => [notionDestinationId(option), option] as const),
    ]),
  };
}

function withBaseAnswers(
  previous: Answers | null,
  { connection, runtime }: { connection: string; runtime: PopupRuntime },
  base: ReadonlyMap<string, NotionResolvedDestination>,
  requested: readonly NotionForm[]
): Answers {
  const scope = scopeOf(previous, connection, runtime);
  const asked = new Set(requested.map(notionDestinationId));
  return {
    ...scope,
    omitted: new Set([
      ...[...scope.omitted].filter((pair) => !base.has(pair)),
      ...[...asked].filter((pair) => !base.has(pair)),
    ]),
    options: new Map([
      ...[...scope.options].filter(([pair]) => !asked.has(pair)),
      ...base,
    ]),
  };
}

function useSiteHost(clipUrl: string | null | undefined): string | null {
  const [host, setHost] = useState<string | null>(null);
  useEffect(() => {
    if (clipUrl !== undefined) {
      setHost(notionSiteHost(clipUrl ?? undefined) ?? null);
    }
  }, [clipUrl]);
  return host;
}

function useChipAnswers({
  base,
  connection,
  forms,
  requested,
  runtime,
}: {
  base: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  connection: string | null;
  forms: readonly NotionForm[];
  requested: readonly NotionForm[] | null;
  runtime: PopupRuntime;
}) {
  const [answers, setAnswers] = useState<Answers | null>(null);
  const current =
    answers?.connection === connection && answers.runtime === runtime
      ? answers
      : null;
  const known = useRef<Answers | null>(current);
  known.current = current;
  useEffect(() => {
    if (connection && base) {
      setAnswers((previous) =>
        withBaseAnswers(
          previous,
          { connection, runtime },
          base,
          requested ?? NO_FORMS
        )
      );
    }
  }, [base, connection, requested, runtime]);
  useEffect(() => {
    if (!connection || forms.length === 0) {
      return;
    }
    let active = true;
    const wanted = new Map(
      forms
        .filter((form) => {
          const pair = notionDestinationId(form);
          return !(
            known.current?.options.has(pair) || known.current?.omitted.has(pair)
          );
        })
        .map((form) => [
          notionDestinationId(form),
          { databaseId: form.databaseId, dataSourceId: form.dataSourceId },
        ])
    );
    if (wanted.size > 0) {
      sendNotionRequest(runtime, {
        action: "notionResolveDestinations",
        background: true,
        destinations: [...wanted.values()],
      }).then((result) => {
        if (active && Result.isSuccess(result)) {
          setAnswers((previous) =>
            withChipAnswers(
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
  answers,
  base,
  requested,
}: {
  answers: Answers | null;
  base: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  requested: readonly NotionForm[] | null;
}): ReadonlyMap<string, NotionResolvedDestination> {
  const covered = base
    ? new Set((requested ?? NO_FORMS).map(notionDestinationId))
    : new Set<string>();
  return new Map([
    ...[...(answers?.options ?? NO_OPTIONS)].filter(
      ([pair]) => !(covered.has(pair) || answers?.omitted.has(pair))
    ),
    ...(base ?? NO_OPTIONS),
  ]);
}

export function useNotionChips({
  baseComparisons,
  baseOptions,
  clipUrl,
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
  clipUrl: string | null | undefined;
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
  const host = useSiteHost(clipUrl);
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
  const answers = useChipAnswers({
    base: baseOptions,
    connection,
    forms: wanted,
    requested,
    runtime,
  });
  const options = useMemo(
    () =>
      active
        ? mergedOptions({ answers, base: baseOptions, requested })
        : undefined,
    [active, answers, baseOptions, requested]
  );
  const { comparisons: chipComparisons } = useNotionFormComparisons(
    runtime,
    forms,
    resolvesAll ? undefined : options,
    true
  );
  const comparisons = resolvesAll ? baseComparisons : chipComparisons;
  const candidateOptions = options ?? baseOptions;
  const candidateComparisons = active ? comparisons : baseComparisons;
  const chips = useMemo(
    () =>
      visibleChipForms({
        chips: seeds,
        comparisons: candidateComparisons,
        enabled,
        forms: forms ?? NO_FORMS,
        options: candidateOptions,
        selected: form,
      }),
    [candidateComparisons, candidateOptions, enabled, form, forms, seeds]
  );
  return { chips, comparisons, options };
}
