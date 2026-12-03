import { useCallback, useEffect, useMemo, useState } from "react";
import type { PaneSurface } from "@/popup/panes";
import { destinationChipForms } from "@/popup/panes/notion/notionChipForms";
import { readNotionTab } from "@/popup/panes/notion/notionClipInput";
import {
  type ClipTarget,
  type LocalClipState,
  tabTarget,
} from "@/popup/panes/notion/notionClipState";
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

export type ClipSite = {
  host: string | null;
  navigating: boolean;
  target: ClipTarget | undefined;
};

function useClipSite(
  runtime: PopupRuntime,
  surface: PaneSurface,
  clipTabId: number | null,
  enabled: boolean
) {
  const [site, setSite] = useState<ClipSite | undefined>(undefined);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let active = true;
    readNotionTab(runtime, surface, clipTabId).then((tab) => {
      if (active) {
        setSite({
          host: notionSiteHost(tab.url) ?? null,
          navigating: Boolean(tab.navigating),
          target: tabTarget(tab),
        });
      }
    });
    return () => {
      active = false;
    };
  }, [clipTabId, enabled, round, runtime, surface]);
  const reread = useCallback(() => {
    setSite(undefined);
    setRound((previous) => previous + 1);
  }, []);
  return { reread, site };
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
  const { reread: rereadSite, site } = useClipSite(
    runtime,
    surface,
    clipTabId,
    chipsEnabled && hasSiteMemory
  );
  const hostReady =
    !chipsEnabled ||
    (ready !== undefined &&
      (!(deciding && hasSiteMemory) || site !== undefined));
  const forms = ready?.forms ?? null;
  const lastFormId = ready?.lastFormId;
  const siteFormId = ready
    ? notionSiteFormId(ready.siteForms, site?.host)
    : undefined;
  const preference = useMemo(
    () => ({ lastFormId, siteFormId }),
    [lastFormId, siteFormId]
  );
  const headCandidates = useMemo(
    () =>
      forms && ready?.token && hostReady
        ? directClipCandidates(forms, preference)
        : NO_FORMS,
    [forms, hostReady, preference, ready?.token]
  );
  const candidates = deciding ? headCandidates : NO_FORMS;
  const chipSeeds = useMemo(
    () =>
      chipsEnabled && forms
        ? destinationChipForms(forms, preference)
        : NO_FORMS,
    [chipsEnabled, forms, preference]
  );
  const judged = form ?? initialForm;
  const resolved = useMemo(() => {
    if (!forms || resolvesAll) {
      return forms;
    }
    if (direct) {
      return null;
    }
    return judged ? formsComparedWith(forms, judged) : forms;
  }, [direct, forms, judged, resolvesAll]);
  const chipForms = useMemo(
    () =>
      forms && chipsEnabled && !deciding
        ? formsComparedWithAny(forms, [
            ...headCandidates.slice(1),
            ...chipSeeds,
          ])
        : NO_FORMS,
    [chipsEnabled, chipSeeds, deciding, forms, headCandidates]
  );
  return {
    candidates,
    chipForms,
    chipSeeds,
    chipsEnabled,
    hostReady,
    rereadSite,
    resolved,
    site,
  };
}
