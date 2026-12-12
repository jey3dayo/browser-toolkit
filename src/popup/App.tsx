import { Result } from "@praha/byethrow";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { APP_NAME } from "@/app_meta";
import { TabsPanel, TabsRoot } from "@/components/shared/Tabs";
import { i18n } from "@/i18n";
import {
  PopupContent,
  PopupContentBody,
  PopupContentHeader,
  PopupShell,
} from "@/popup/components/PopupLayout";
import { Sidebar } from "@/popup/components/Sidebar";
import { handleCopyTitleLinkFailureOnPopupOpen } from "@/popup/copy-title-link-failure";
import { replaceHashSafely } from "@/popup/hash";
import { getNavigationItems } from "@/popup/navigation-items";
import {
  canSurfaceRender,
  coercePaneId,
  getDefaultPane,
  type HomeFocusRequest,
  type NotionEditSection,
  type NotionFocusRequest,
  type PaneFocusTarget,
  type PaneId,
  type PaneNavigateOptions,
  type PaneSurface,
  parsePaneHash,
  redirectPaneForSurface,
  resolvePaneIdForSurface,
} from "@/popup/panes";
import { ActionsPane } from "@/popup/panes/ActionsPane";
import { CalendarPane } from "@/popup/panes/CalendarPane";
import { CreateLinkPane } from "@/popup/panes/CreateLinkPane";
import { HistoryPane } from "@/popup/panes/HistoryPane";
import { HomePane } from "@/popup/panes/HomePane";
import type { NotionSettingsGuard } from "@/popup/panes/NotionPane";
import { NotionOptionsPane } from "@/popup/panes/notion/NotionOptionsPane";
import { SearchBlocklistPane } from "@/popup/panes/SearchBlocklistPane";
import { SearchEnginesPane } from "@/popup/panes/SearchEnginesPane";
import { SearchGroupsPane } from "@/popup/panes/SearchGroupsPane";
import { SettingsPane } from "@/popup/panes/SettingsPane";
import { TablePane } from "@/popup/panes/TablePane";
import { TemplatesPane } from "@/popup/panes/TemplatesPane";
import { createPopupRuntime } from "@/popup/runtime";
import { ToastHost } from "@/ui/toast";
import { createNotifications } from "@/ui/toast-manager";
import type { LinkFormat } from "@/utils/link_format";

type CreateLinkInitialState = {
  link: {
    title: string;
    url: string;
  };
  format: LinkFormat;
} | null;

type FocusRequest = { target: "token" } | NotionFocusRequest | HomeFocusRequest;

type EditedForm = {
  formId?: string | null;
  section?: NotionEditSection | null;
};

function requestFocus(
  target: PaneFocusTarget | null,
  { formId, section }: EditedForm = {}
): FocusRequest | null {
  if (target === "token") {
    return { target };
  }
  if (target === "notion-clip") {
    return { target };
  }
  if (target === "notion-edit-form" && formId) {
    return { formId, section: section ?? undefined, target };
  }
  return target ? { target } : null;
}

function notionFocusRequest(
  request: FocusRequest | null
): NotionFocusRequest | null {
  return request?.target === "token" || request?.target === "notion-clip"
    ? null
    : request;
}

export type PopupAppProps = {
  clipTabId?: number | null;
  surface?: PaneSurface;
};

export function PopupApp({
  clipTabId = null,
  surface = "popup",
}: PopupAppProps): React.JSX.Element {
  const { t } = useTranslation(undefined, { i18n });

  const initialHash = useMemo(() => parsePaneHash(window.location.hash), []);
  const [tabValue, setTabValue] = useState<PaneId>(() =>
    resolvePaneIdForSurface(initialHash.paneId, surface)
  );
  const isHomeActive = tabValue === "pane-home";
  const [hasOpenedHome, setHasOpenedHome] = useState(isHomeActive);
  if (isHomeActive && !hasOpenedHome) {
    setHasOpenedHome(true);
  }
  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  const notionNavigationGuard = useRef<((proceed: () => void) => void) | null>(
    null
  );
  const notionSettingsGuard = useRef<NotionSettingsGuard | null>(null);
  const [focusRequest, setFocusRequest] = useState(() =>
    initialHash.paneId === tabValue
      ? requestFocus(initialHash.focus, initialHash)
      : null
  );

  const runtime = useMemo(() => createPopupRuntime(), []);
  const notifications = useMemo(() => createNotifications(), []);

  const [createLinkInitial, setCreateLinkInitial] =
    useState<CreateLinkInitialState>(null);

  const selectPane = useCallback(
    (
      paneId: PaneId,
      focus: PaneFocusTarget | null = null,
      edited: EditedForm = {}
    ) => {
      const proceed = () => {
        setTabValue(paneId);
        setFocusRequest(requestFocus(focus, edited));
      };
      if (tabValue === "pane-notion" && (paneId !== tabValue || focus)) {
        const guard = notionNavigationGuard.current;
        if (guard) {
          guard(proceed);
          return;
        }
      }
      proceed();
    },
    [tabValue]
  );

  const navigate = useCallback(
    (paneId: PaneId, options?: PaneNavigateOptions, returnTo?: HTMLElement) => {
      if (
        canSurfaceRender(surface, paneId) &&
        (!options?.surface || options.surface === surface)
      ) {
        selectPane(paneId, options?.focus, options);
        return;
      }

      const proceed = () => {
        runtime
          .openOptionsPane(paneId, options)
          .then((result) => {
            if (Result.isFailure(result)) {
              notifications.notify.error(result.error);
              return;
            }
            if (surface === "popup") {
              window.close();
            }
          })
          .catch((error: unknown) => {
            notifications.notify.error(
              error instanceof Error ? error.message : String(error)
            );
          });
      };
      const guard = notionSettingsGuard.current;
      if (paneId === "pane-settings" && guard) {
        guard(proceed, returnTo);
      } else {
        proceed();
      }
    },
    [notifications.notify, runtime, selectPane, surface]
  );

  const openSettingsSurface = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      navigate("pane-settings", undefined, event.currentTarget);
    },
    [navigate]
  );

  const handleTabValueChange = useCallback(
    (value: string) => {
      selectPane(resolvePaneIdForSurface(coercePaneId(value), surface));
    },
    [selectPane, surface]
  );

  const syncFromHash = useEffectEvent(() => {
    const hash = parsePaneHash(window.location.hash);
    const { paneId: hashPaneId, focus } = hash;
    if (!hashPaneId) {
      return;
    }
    const paneId = redirectPaneForSurface(hashPaneId, surface);
    if (!canSurfaceRender(surface, paneId)) {
      if (surface === "options") {
        replaceHashSafely(window, `#${tabValue}`);
        selectPane(getDefaultPane(surface));
      }
      return;
    }
    if (notionNavigationGuard.current && tabValue === "pane-notion") {
      replaceHashSafely(window, "#pane-notion");
    }
    selectPane(
      paneId,
      focus ??
        (paneId === "pane-notion" && surface === "options"
          ? "notion-forms"
          : null),
      hash
    );
  });

  useEffect(() => {
    const handleHashChange = () => {
      syncFromHash();
    };

    window.addEventListener("hashchange", handleHashChange);
    return () => {
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, []);

  useEffect(() => {
    replaceHashSafely(window, `#${tabValue}`);
  }, [tabValue]);

  useEffect(() => {
    if (
      surface !== "options" ||
      tabValue !== "pane-settings" ||
      focusRequest?.target !== "token"
    ) {
      return;
    }
    tokenInputRef.current?.focus();
  }, [focusRequest, surface, tabValue]);

  const currentNavigationItem = getNavigationItems(surface).find(
    (navigationItem) => navigationItem.id === tabValue
  );
  const currentPaneLabel = currentNavigationItem
    ? t(currentNavigationItem.labelKey)
    : APP_NAME;

  useEffect(() => {
    document.title =
      surface === "options" ? `${currentPaneLabel} - ${APP_NAME}` : APP_NAME;
  }, [currentPaneLabel, surface]);

  useEffect(() => {
    if (surface !== "popup") {
      return;
    }
    handleCopyTitleLinkFailureOnPopupOpen({
      navigateToCreateLink: () => setTabValue("pane-create-link"),
      notify: notifications.notify,
      runtime,
      setCreateLinkInitial: (value) => setCreateLinkInitial(value),
    }).catch(() => {});
  }, [notifications.notify, runtime, surface]);

  return (
    <TabsRoot onValueChange={handleTabValueChange} value={tabValue}>
      <PopupShell>
        <ToastHost
          placement="surface"
          portalContainer={document.body}
          toastManager={notifications.toastManager}
        />
        <PopupContent>
          {isHomeActive ? null : (
            <PopupContentHeader>
              <h1 className="content-title">{currentPaneLabel}</h1>
            </PopupContentHeader>
          )}

          <PopupContentBody>
            <TabsPanel value="pane-actions">
              <ActionsPane
                navigate={navigate}
                notify={notifications.notify}
                runtime={runtime}
              />
            </TabsPanel>
            <TabsPanel value="pane-calendar">
              <CalendarPane
                navigate={navigate}
                notify={notifications.notify}
                runtime={runtime}
              />
            </TabsPanel>
            <TabsPanel value="pane-table">
              <TablePane notify={notifications.notify} runtime={runtime} />
            </TabsPanel>
            <TabsPanel value="pane-create-link">
              <CreateLinkPane
                initialFormat={createLinkInitial?.format}
                initialLink={createLinkInitial?.link}
                notify={notifications.notify}
                runtime={runtime}
              />
            </TabsPanel>
            {surface === "popup" ? (
              <TabsPanel keepMounted={hasOpenedHome} value="pane-home">
                <HomePane
                  clipIntent={
                    focusRequest?.target === "notion-clip" ? focusRequest : null
                  }
                  clipTabId={clipTabId}
                  isActive={isHomeActive}
                  navigate={navigate}
                  notify={notifications.notify}
                  runtime={runtime}
                  settingsGuard={notionSettingsGuard}
                />
              </TabsPanel>
            ) : null}
            <TabsPanel value="pane-search-blocklist">
              <SearchBlocklistPane
                notify={notifications.notify}
                runtime={runtime}
              />
            </TabsPanel>
            {surface === "options" ? (
              <>
                <TabsPanel value="pane-notion">
                  <NotionOptionsPane
                    focusRequest={notionFocusRequest(focusRequest)}
                    navigationGuard={notionNavigationGuard}
                    navigate={navigate}
                    notify={notifications.notify}
                    runtime={runtime}
                  />
                </TabsPanel>
                <TabsPanel value="pane-search-engines">
                  <SearchEnginesPane
                    notify={notifications.notify}
                    runtime={runtime}
                  />
                </TabsPanel>
                <TabsPanel value="pane-search-groups">
                  <SearchGroupsPane
                    notify={notifications.notify}
                    runtime={runtime}
                  />
                </TabsPanel>
                <TabsPanel value="pane-templates">
                  <TemplatesPane
                    notify={notifications.notify}
                    runtime={runtime}
                  />
                </TabsPanel>
                <TabsPanel value="pane-history">
                  <HistoryPane
                    notify={notifications.notify}
                    runtime={runtime}
                  />
                </TabsPanel>
                <TabsPanel value="pane-settings">
                  <SettingsPane
                    notify={notifications.notify}
                    runtime={runtime}
                    tokenInputRef={tokenInputRef}
                  />
                </TabsPanel>
              </>
            ) : null}
          </PopupContentBody>
        </PopupContent>

        <Sidebar onOpenOptions={openSettingsSurface} surface={surface} />
      </PopupShell>
    </TabsRoot>
  );
}
