import { Stack } from "@/components/shared/Layout";
import type { HomeFocusRequest, PaneNavigator } from "@/popup/panes";
import { HomeSearchBar } from "@/popup/panes/home/HomeSearchBar";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";

type HomePaneProps = PopupPaneBaseProps & {
  clipIntent: HomeFocusRequest | null;
  isActive: boolean;
  navigate: PaneNavigator;
};

export function HomePane({
  clipIntent,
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
