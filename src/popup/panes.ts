const PANE_IDS = [
  "pane-actions",
  "pane-calendar",
  "pane-table",
  "pane-create-link",
  "pane-home",
  "pane-notion",
  "pane-search-engines",
  "pane-search-groups",
  "pane-search-blocklist",
  "pane-templates",
  "pane-history",
  "pane-settings",
] as const;
export type PaneId = (typeof PANE_IDS)[number];

export type PaneSurface = "popup" | "options";

const NOTION_FOCUS_TARGETS = [
  "notion-token",
  "notion-forms",
  "notion-new-form",
] as const;
export type NotionFocusTarget = (typeof NOTION_FOCUS_TARGETS)[number];
export type NotionFocusRequest = { target: NotionFocusTarget };
const HOME_FOCUS_TARGETS = ["notion-clip"] as const;
export type HomeFocusRequest = { target: (typeof HOME_FOCUS_TARGETS)[number] };
const PANE_FOCUS_TARGETS = [
  "token",
  ...NOTION_FOCUS_TARGETS,
  ...HOME_FOCUS_TARGETS,
] as const;
export type PaneFocusTarget = (typeof PANE_FOCUS_TARGETS)[number];

export const NOTION_CLIP_INTENT_HASH = "#pane-home?focus=notion-clip";

export type PaneNavigateOptions = {
  focus?: PaneFocusTarget;
  surface?: PaneSurface;
};

export type PaneNavigator = (
  paneId: PaneId,
  options?: PaneNavigateOptions
) => void;

const PANE_SURFACES: Record<PaneId, PaneSurface> = {
  "pane-actions": "popup",
  "pane-calendar": "popup",
  "pane-create-link": "popup",
  "pane-history": "options",
  "pane-home": "popup",
  "pane-notion": "options",
  "pane-search-blocklist": "popup",
  "pane-search-engines": "options",
  "pane-search-groups": "options",
  "pane-settings": "options",
  "pane-table": "popup",
  "pane-templates": "options",
};

const DEFAULT_PANE_BY_SURFACE: Record<PaneSurface, PaneId> = {
  options: "pane-settings",
  popup: "pane-home",
};

const LEGACY_PANE_IDS: Record<string, PaneId> = {
  "pane-debug": "pane-settings",
};

const HASH_PREFIX_REGEX = /^#/;

function resolvePaneId(value: string): PaneId | null {
  const known = PANE_IDS.find((paneId) => paneId === value);
  if (known) {
    return known;
  }
  return Object.hasOwn(LEGACY_PANE_IDS, value) ? LEGACY_PANE_IDS[value] : null;
}

export function getPaneSurface(paneId: PaneId): PaneSurface {
  return PANE_SURFACES[paneId];
}

export function canSurfaceRender(
  surface: PaneSurface,
  paneId: PaneId
): boolean {
  return getPaneSurface(paneId) === surface;
}

export function redirectPaneForSurface(
  paneId: PaneId,
  surface: PaneSurface
): PaneId {
  return surface === "popup" && paneId === "pane-notion" ? "pane-home" : paneId;
}

const SURFACE_PAGES: Record<PaneSurface, string> = {
  options: "options.html",
  popup: "popup.html",
};

export function getPaneSurfacePage(paneId: PaneId): string {
  return SURFACE_PAGES[getPaneSurface(paneId)];
}

export function getDefaultPane(surface: PaneSurface): PaneId {
  return DEFAULT_PANE_BY_SURFACE[surface];
}

export function coercePaneId(value: unknown): PaneId {
  if (typeof value !== "string") {
    return "pane-actions";
  }
  return resolvePaneId(value) ?? "pane-actions";
}

export type PaneHash = {
  paneId: PaneId | null;
  focus: PaneFocusTarget | null;
};

export function parsePaneHash(hash: string): PaneHash {
  const raw = hash.replace(HASH_PREFIX_REGEX, "");
  const separatorIndex = raw.indexOf("?");
  const paneValue = separatorIndex === -1 ? raw : raw.slice(0, separatorIndex);
  const query = separatorIndex === -1 ? "" : raw.slice(separatorIndex + 1);

  const value = new URLSearchParams(query).get("focus");
  const focus = PANE_FOCUS_TARGETS.find((target) => target === value) ?? null;
  const paneId = resolvePaneId(paneValue);
  return {
    focus,
    paneId:
      paneId === "pane-settings" &&
      (focus === "notion-token" || focus === "notion-forms")
        ? "pane-notion"
        : paneId,
  };
}

export function resolvePaneIdForSurface(
  paneId: PaneId | null,
  surface: PaneSurface
): PaneId {
  const target = paneId && redirectPaneForSurface(paneId, surface);
  if (target && canSurfaceRender(surface, target)) {
    return target;
  }
  return getDefaultPane(surface);
}
