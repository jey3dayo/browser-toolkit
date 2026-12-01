import { Stack } from "@/components/shared/Layout";
import type { HomeFocusRequest, PaneNavigator } from "@/popup/panes";
import { HomeSearchBar } from "@/popup/panes/home/HomeSearchBar";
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
    <Stack>
      <HomeSearchBar
        isActive={isActive && !clipIntent}
        notify={notify}
        runtime={runtime}
      />
      <NotionPane
        clipIntent={clipIntent}
        clipTabId={clipTabId}
        direct
        isActive={isActive}
        navigate={navigate}
        notify={notify}
        runtime={runtime}
        surface="popup"
      />
    </Stack>
  );
}
