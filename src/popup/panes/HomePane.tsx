import { Stack } from "@/components/shared/Layout";
import type { PaneNavigator } from "@/popup/panes";
import { HomeSearchBar } from "@/popup/panes/home/HomeSearchBar";
import { NotionPane } from "@/popup/panes/NotionPane";
import type { PopupPaneBaseProps } from "@/popup/panes/types";

type HomePaneProps = PopupPaneBaseProps & {
  isActive: boolean;
  navigate: PaneNavigator;
};

export function HomePane({
  isActive,
  navigate,
  notify,
  runtime,
}: HomePaneProps): React.JSX.Element {
  return (
    <Stack>
      <HomeSearchBar isActive={isActive} notify={notify} runtime={runtime} />
      <NotionPane
        isActive={isActive}
        navigate={navigate}
        notify={notify}
        runtime={runtime}
        surface="popup"
      />
    </Stack>
  );
}
