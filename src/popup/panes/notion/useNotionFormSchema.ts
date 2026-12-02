import { Result } from "@praha/byethrow";
import { useCallback, useEffect, useRef, useState } from "react";
import { sendNotionRequest } from "@/popup/panes/notion/notionRuntime";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseDestination,
  NotionDatabaseOption,
  NotionDatabaseSchema,
  NotionError,
  NotionProperty,
} from "@/schemas/notion";

export type SchemaLookup =
  | { status: "loading" }
  | { status: "error"; error: NotionError }
  | { status: "ready"; value: NotionDatabaseSchema };

export function useNotionFormSchema(
  runtime: PopupRuntime,
  selection: NotionDatabaseDestination | null,
  savedToken: string | null
) {
  const [loadedSchema, setLoadedSchema] = useState<{
    lookup: SchemaLookup;
    runtime: PopupRuntime;
    savedToken: string;
    selection: NotionDatabaseDestination;
  } | null>(null);
  const [lastSchema, setLastSchema] = useState<NotionDatabaseSchema | null>(
    null
  );
  const [knownProperties, setKnownProperties] = useState<
    ReadonlyMap<string, NotionProperty>
  >(new Map());
  const [schemaAttempt, setSchemaAttempt] = useState(0);
  const answeredAttempt = useRef(0);
  let schema: SchemaLookup = { status: "loading" };
  if (!savedToken) {
    schema = { error: { kind: "token-missing" }, status: "error" };
  } else if (
    loadedSchema?.runtime === runtime &&
    loadedSchema.savedToken === savedToken &&
    loadedSchema.selection === selection
  ) {
    ({ lookup: schema } = loadedSchema);
  }

  useEffect(() => {
    if (!(selection && savedToken)) {
      return;
    }
    let active = true;
    sendNotionRequest(runtime, {
      action: "notionGetDatabaseSchema",
      allowStale: true,
      databaseId: selection.databaseId,
      dataSourceId: selection.dataSourceId,
      ...(answeredAttempt.current !== schemaAttempt && { refresh: true }),
    }).then((result) => {
      if (!active) {
        return;
      }
      answeredAttempt.current = schemaAttempt;
      const setSchema = (lookup: SchemaLookup) =>
        setLoadedSchema({ lookup, runtime, savedToken, selection });
      if (Result.isFailure(result)) {
        setSchema({ error: result.error, status: "error" });
        return;
      }
      const next = result.value;
      if (!sameDestination(selection, next)) {
        setSchema({ error: { kind: "invalid-response" }, status: "error" });
        return;
      }
      setKnownProperties((previous) =>
        mergeKnownProperties(previous, next.properties)
      );
      setLastSchema(next);
      setSchema({ status: "ready", value: next });
    });
    return () => {
      active = false;
    };
  }, [runtime, savedToken, schemaAttempt, selection]);

  const refreshSchema = useCallback(() => {
    setLoadedSchema(null);
    setSchemaAttempt((value) => value + 1);
  }, []);

  const replaceProperties = useCallback(
    (destination: NotionDatabaseDestination, properties: NotionProperty[]) => {
      setLoadedSchema((current) =>
        current?.lookup.status === "ready" &&
        sameDestination(current.selection, destination)
          ? {
              ...current,
              lookup: {
                status: "ready",
                value: {
                  ...current.lookup.value,
                  properties,
                  stale: undefined,
                },
              },
            }
          : current
      );
      setLastSchema((current) =>
        current && sameDestination(current, destination)
          ? { ...current, properties, stale: undefined }
          : current
      );
      setKnownProperties((previous) =>
        mergeKnownProperties(previous, properties)
      );
    },
    []
  );

  const clearSchema = useCallback(() => {
    setKnownProperties(new Map());
    setLastSchema(null);
    setLoadedSchema(null);
  }, []);

  return {
    clearSchema,
    knownProperties,
    lastSchema,
    refreshSchema,
    replaceProperties,
    schema,
  };
}

export function sameDestination(
  first: Pick<NotionDatabaseOption, "databaseId" | "dataSourceId"> | null,
  second: Pick<NotionDatabaseOption, "databaseId" | "dataSourceId"> | null
): boolean {
  return (
    first?.databaseId === second?.databaseId &&
    first?.dataSourceId === second?.dataSourceId
  );
}

function mergeKnownProperties(
  previous: ReadonlyMap<string, NotionProperty>,
  properties: NotionProperty[]
): ReadonlyMap<string, NotionProperty> {
  const next = new Map(previous);
  for (const property of properties) {
    const old = previous.get(property.id);
    if ("options" in property && old && "options" in old) {
      const choices = [...old.options, ...property.options];
      next.set(property.id, {
        ...property,
        options: [
          ...new Map(choices.map((option) => [option.id, option])).values(),
        ],
      });
    } else {
      next.set(property.id, property);
    }
  }
  return next;
}
