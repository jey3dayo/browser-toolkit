import type { HomeFocusRequest, PaneNavigator } from "@/popup/panes";
import {
  type NotionClipNavigationGuard,
  NotionPane,
} from "@/popup/panes/NotionPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";

type HomePaneProps = PopupPaneBaseProps & {
  clipIntent: HomeFocusRequest | null;
  clipTabId: number | null;
  isActive: boolean;
  navigate: PaneNavigator;
  settingsGuard?: React.RefObject<NotionClipNavigationGuard | null>;
};

export function HomePane({
  clipIntent,
  clipTabId,
  isActive,
  navigate,
  notify,
  runtime,
  settingsGuard,
}: HomePaneProps): React.JSX.Element {
  return (
    <NotionPane
      clipIntent={clipIntent}
      clipTabId={clipTabId}
      direct
      headingLevel={isActive ? 1 : 2}
      isActive={isActive}
      navigate={navigate}
      notify={notify}
      runtime={runtime}
      navigationGuard={settingsGuard}
      surface="popup"
    />
  );
}
