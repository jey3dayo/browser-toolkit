import type { HomeFocusRequest, PaneNavigator } from "@/popup/panes";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";

type HomePaneProps = PopupPaneBaseProps & {
  clipIntent: HomeFocusRequest | null;
  clipTabId: number | null;
  isActive: boolean;
  navigate: PaneNavigator;
};

export function HomePane({
  clipIntent,
  clipTabId,
  isActive,
  navigate,
  notify,
  runtime,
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
      surface="popup"
    />
  );
}
