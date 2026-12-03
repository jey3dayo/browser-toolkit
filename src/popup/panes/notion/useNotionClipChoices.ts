import { useEffect, useMemo, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import { destinationChipForms } from "@/popup/panes/notion/notionChipForms";
import { readNotionTab } from "@/popup/panes/notion/notionClipInput";
import type { LocalClipState } from "@/popup/panes/notion/notionClipState";
import {
  directClipCandidates,
  formsComparedWith,
} from "@/popup/panes/notion/notionDirectClip";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionForm } from "@/schemas/notion";
import { notionSiteFormId, notionSiteHost } from "@/utils/notion_site_forms";

export const NO_FORMS: readonly NotionForm[] = [];

function formsComparedWithAny(
  forms: readonly NotionForm[],
  seeds: readonly NotionForm[]
): NotionForm[] {
  const matched = new Set(
    seeds.flatMap((seed) => formsComparedWith(forms, seed).map(({ id }) => id))
  );
  return forms.filter(({ id }) => matched.has(id));
}

function useClipSiteHost(
  runtime: PopupRuntime,
  surface: PaneSurface,
  clipTabId: number | null,
  enabled: boolean
): string | null | undefined {
  const [host, setHost] = useState<string | null>();
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    readNotionTab(runtime, surface, clipTabId).then((tab) => {
      if (active) {
        setHost(notionSiteHost(tab.url) ?? null);
      }
    });
    return () => {
      active = false;
    };
  }, [clipTabId, enabled, runtime, surface]);
  return host;
}

export function useNotionClipChoices({
  clipTabId,
  deciding,
  direct,
  form,
  initialForm,
  local,
  resolvesAll,
  runtime,
  surface,
}: {
  clipTabId: number | null;
  deciding: boolean;
  direct: boolean;
  form: NotionForm | undefined;
  initialForm: NotionForm | undefined;
  local: LocalClipState;
  resolvesAll: boolean;
  runtime: PopupRuntime;
  surface: PaneSurface;
}) {
  const chipsEnabled = surface === "popup" && direct;
  const ready = local.status === "ready" ? local : undefined;
  const hasSiteMemory = Boolean(ready?.siteForms.length);
  const siteHost = useClipSiteHost(
    runtime,
    surface,
    clipTabId,
    chipsEnabled && hasSiteMemory
  );
  const hostReady =
    !chipsEnabled ||
    (ready !== undefined && (!hasSiteMemory || siteHost !== undefined));
  const forms = ready?.forms ?? null;
  const lastFormId = ready?.lastFormId;
  const siteFormId = ready
    ? notionSiteFormId(ready.siteForms, siteHost)
    : undefined;
  const preference = useMemo(
    () => ({ lastFormId, siteFormId }),
    [lastFormId, siteFormId]
  );
  const candidates = useMemo(
    () =>
      deciding && forms && ready?.token
        ? directClipCandidates(forms, preference)
        : NO_FORMS,
    [deciding, forms, preference, ready?.token]
  );
  const chipSeeds = useMemo(
    () =>
      chipsEnabled && forms
        ? destinationChipForms(forms, preference)
        : NO_FORMS,
    [chipsEnabled, forms, preference]
  );
  const judged = chipsEnabled
    ? undefined
    : (form ?? candidates[0] ?? initialForm);
  const resolved = useMemo(() => {
    if (!forms || resolvesAll) {
      return forms;
    }
    if (!hostReady) {
      return null;
    }
    const seeds = judged ? [judged] : chipSeeds;
    return seeds.length > 0 ? formsComparedWithAny(forms, seeds) : forms;
  }, [chipSeeds, forms, hostReady, judged, resolvesAll]);
  return { candidates, chipSeeds, chipsEnabled, hostReady, resolved };
}
