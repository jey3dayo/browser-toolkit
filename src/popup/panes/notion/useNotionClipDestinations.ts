import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formsComparedWith } from "@/popup/panes/notion/notionDirectClip";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import { useNotionDestinations } from "@/popup/panes/notion/useNotionDestinations";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseDestination,
  NotionError,
  NotionForm,
  NotionResolvedDestination,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";

const NO_FORMS: readonly NotionForm[] = [];
const NO_OPTIONS: ReadonlyMap<string, NotionResolvedDestination> = new Map();

export type CandidateResolution = {
  error?: NotionError;
  status: "pending" | "resolved" | "empty" | "failed";
};

type Answers = {
  connection: string | null;
  options: ReadonlyMap<string, NotionResolvedDestination>;
  runtime: PopupRuntime;
};

type Outcome = {
  attempt: number;
  candidates: readonly NotionForm[];
  connection: string | null;
  error?: NotionError;
  runtime: PopupRuntime;
  status: "resolved" | "empty" | "failed";
};

function pairOf({
  databaseId,
  dataSourceId,
}: NotionDatabaseDestination): NotionDatabaseDestination {
  return { databaseId, dataSourceId };
}

async function resolvePairs(
  runtime: PopupRuntime,
  forms: readonly NotionForm[],
  refresh: boolean
) {
  const pairs = new Map(
    forms.map((form) => [notionDestinationId(form), pairOf(form)])
  );
  const result = await sendNotionRequest(runtime, {
    action: "notionResolveDestinations",
    destinations: [...pairs.values()],
    ...(refresh && { refresh }),
  });
  if (Result.isFailure(result)) {
    return result;
  }
  return Result.succeed(
    result.value.filter(
      (option) => option.label && pairs.has(notionDestinationId(option))
    )
  );
}

function useAnswers(runtime: PopupRuntime, connection: string | null) {
  const [answers, setAnswers] = useState<Answers | null>(null);
  const current =
    answers?.connection === connection && answers.runtime === runtime
      ? answers.options
      : NO_OPTIONS;
  const latest = useRef(current);
  latest.current = current;
  const add = useCallback(
    (options: readonly NotionResolvedDestination[]) => {
      setAnswers((previous) => {
        const base =
          previous?.connection === connection && previous.runtime === runtime
            ? previous.options
            : NO_OPTIONS;
        return {
          connection,
          options: new Map([
            ...base,
            ...options.map(
              (option) => [notionDestinationId(option), option] as const
            ),
          ]),
          runtime,
        };
      });
    },
    [connection, runtime]
  );
  return { add, latest, options: current };
}

type Resolver = {
  add: (options: readonly NotionResolvedDestination[]) => void;
  candidates: readonly NotionForm[];
  forms: readonly NotionForm[];
  isActive: () => boolean;
  refresh: boolean;
  runtime: PopupRuntime;
};

type Settled = { error?: NotionError; status: "resolved" | "empty" | "failed" };

async function addPeers(
  resolver: Resolver,
  candidate: NotionForm
): Promise<boolean> {
  const own = notionDestinationId(candidate);
  const peers = formsComparedWith(resolver.forms, candidate).filter(
    (form) => notionDestinationId(form) !== own
  );
  if (peers.length === 0) {
    return true;
  }
  const compared = await resolvePairs(
    resolver.runtime,
    peers,
    resolver.refresh
  );
  if (Result.isSuccess(compared) && resolver.isActive()) {
    resolver.add(compared.value);
  }
  return resolver.isActive();
}

async function resolveFrom(
  resolver: Resolver,
  index: number,
  failure: NotionError | undefined
): Promise<Settled | undefined> {
  const candidate = resolver.candidates[index];
  if (!candidate) {
    return failure ? { error: failure, status: "failed" } : { status: "empty" };
  }
  const own = await resolvePairs(
    resolver.runtime,
    [candidate],
    resolver.refresh
  );
  if (!resolver.isActive()) {
    return undefined;
  }
  const option = Result.isSuccess(own) ? own.value[0] : undefined;
  if (!option) {
    const error = Result.isFailure(own) ? own.error : undefined;
    return resolveFrom(resolver, index + 1, failure ?? error);
  }
  resolver.add([option]);
  if (index === 0 && !(await addPeers(resolver, candidate))) {
    return undefined;
  }
  return { status: "resolved" };
}

function useCandidateResolution({
  add,
  attempt,
  candidates,
  connection,
  forms,
  runtime,
}: {
  add: (options: readonly NotionResolvedDestination[]) => void;
  attempt: number;
  candidates: readonly NotionForm[];
  connection: string | null;
  forms: readonly NotionForm[] | null;
  runtime: PopupRuntime;
}): CandidateResolution {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  useEffect(() => {
    if (!connection || candidates.length === 0) {
      return;
    }
    let active = true;
    resolveFrom(
      {
        add,
        candidates,
        forms: forms ?? NO_FORMS,
        isActive: () => active,
        refresh: attempt > 0,
        runtime,
      },
      0,
      undefined
    ).then((settled) => {
      if (settled && active) {
        setOutcome({ ...settled, attempt, candidates, connection, runtime });
      }
    });
    return () => {
      active = false;
    };
  }, [add, attempt, candidates, connection, forms, runtime]);
  if (
    outcome?.attempt === attempt &&
    outcome.candidates === candidates &&
    outcome.connection === connection &&
    outcome.runtime === runtime
  ) {
    return { error: outcome.error, status: outcome.status };
  }
  return { status: "pending" };
}

function useChipDestinations({
  add,
  chipForms,
  connection,
  latest,
  runtime,
}: {
  add: (options: readonly NotionResolvedDestination[]) => void;
  chipForms: readonly NotionForm[];
  connection: string | null;
  latest: React.RefObject<ReadonlyMap<string, NotionResolvedDestination>>;
  runtime: PopupRuntime;
}) {
  useEffect(() => {
    if (!connection || chipForms.length === 0) {
      return;
    }
    let active = true;
    const wanted = new Map(
      chipForms
        .filter((form) => !latest.current.has(notionDestinationId(form)))
        .map((form) => [notionDestinationId(form), form])
    );
    for (const form of wanted.values()) {
      resolvePairs(runtime, [form], false).then((result) => {
        if (active && Result.isSuccess(result)) {
          add(result.value);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [add, chipForms, connection, latest, runtime]);
}

export function useNotionClipDestinations(
  runtime: PopupRuntime,
  {
    candidates,
    chipForms,
    connection,
    forms,
    resolved,
    selected,
  }: {
    candidates: readonly NotionForm[];
    chipForms: readonly NotionForm[];
    connection: string | null;
    forms: readonly NotionForm[] | null;
    resolved: readonly NotionForm[] | null;
    selected: NotionForm | undefined;
  }
) {
  const [attempt, setAttempt] = useState(0);
  const { add, latest, options: answered } = useAnswers(runtime, connection);
  const resolution = useCandidateResolution({
    add,
    attempt,
    candidates,
    connection,
    forms,
    runtime,
  });
  useChipDestinations({ add, chipForms, connection, latest, runtime });
  const unanswered =
    selected && !answered.has(notionDestinationId(selected))
      ? selected
      : undefined;
  const bundleForms = useMemo(
    () => resolved ?? (unanswered ? [unanswered] : null),
    [resolved, unanswered]
  );
  const bundled = useNotionDestinations(runtime, bundleForms, connection);
  const retryResolution = useCallback(
    () => setAttempt((previous) => previous + 1),
    []
  );
  const bundledActive = Boolean(bundleForms?.length);
  const options = useMemo(
    () =>
      bundled.options && bundledActive
        ? new Map([...answered, ...bundled.options])
        : answered,
    [answered, bundled.options, bundledActive]
  );
  const destinations = useMemo(
    () => ({
      error: bundledActive ? bundled.error : resolution.error,
      loading: bundledActive
        ? bundled.loading
        : resolution.status === "pending" && candidates.length > 0,
      options: options.size > 0 || bundledActive ? options : undefined,
      refresh: bundled.refresh,
      staleSince: bundled.staleSince,
    }),
    [bundled, bundledActive, candidates.length, options, resolution]
  );
  return { destinations, resolution, retryResolution };
}
