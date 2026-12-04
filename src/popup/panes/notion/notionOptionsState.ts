import type {
  ListNotice,
  OptionsView,
  resolveNotionFocusRequest,
} from "@/popup/panes/notion/notionOptionsView";
import type { NotionForm } from "@/schemas/notion";

type ReturnFocus = { formId?: string };

type NotionOptionsState = {
  dirty: boolean;
  focusTarget: "notion-token" | "notion-forms" | null;
  listNotice: ListNotice | null;
  newFormKey: number;
  returnFocus: ReturnFocus | null;
  tokenOpen: boolean | null;
  view: OptionsView | null;
};

export type NotionOptionsAction =
  | { type: "tokenSettled"; hasToken: boolean }
  | {
      type: "focusRequested";
      requested: ReturnType<typeof resolveNotionFocusRequest>;
    }
  | { type: "focusHandled" }
  | { type: "tokenToggled" }
  | { type: "tokenSettingsOpened" }
  | { type: "editorClosed"; formId?: string }
  | { type: "dirtyChanged"; dirty: boolean }
  | { type: "returnFocusRequested"; formId?: string }
  | { type: "viewOpened"; view: OptionsView }
  | { type: "viewSwitched"; view: OptionsView }
  | { type: "formCreated"; form: NotionForm }
  | { type: "noticeSet"; notice: ListNotice | null };

export const initialNotionOptionsState: NotionOptionsState = {
  dirty: false,
  focusTarget: null,
  listNotice: null,
  newFormKey: 0,
  returnFocus: null,
  tokenOpen: null,
  view: null,
};

// 変化がなければ前の state 参照を返し、React が子の再描画を省けるようにする（pane 関数自体は実行され得る）
function settle(
  state: NotionOptionsState,
  next: NotionOptionsState
): NotionOptionsState {
  return state.dirty === next.dirty &&
    state.focusTarget === next.focusTarget &&
    state.listNotice === next.listNotice &&
    state.newFormKey === next.newFormKey &&
    state.returnFocus === next.returnFocus &&
    state.tokenOpen === next.tokenOpen &&
    state.view === next.view
    ? state
    : next;
}

export function notionOptionsReducer(
  state: NotionOptionsState,
  action: NotionOptionsAction
): NotionOptionsState {
  switch (action.type) {
    case "tokenSettled":
      return settle(state, {
        ...state,
        tokenOpen: state.tokenOpen ?? !action.hasToken,
      });
    case "focusRequested": {
      const { focus, notice, view } = action.requested;
      return settle(state, {
        dirty: false,
        focusTarget: focus,
        listNotice: notice,
        newFormKey:
          view?.type === "new" ? state.newFormKey + 1 : state.newFormKey,
        returnFocus: null,
        tokenOpen: focus === "notion-token" ? true : state.tokenOpen,
        view,
      });
    }
    case "focusHandled":
      return settle(state, { ...state, focusTarget: null });
    case "tokenToggled":
      return { ...state, tokenOpen: !state.tokenOpen };
    case "tokenSettingsOpened":
      return settle(state, {
        ...state,
        dirty: false,
        focusTarget: "notion-token",
        listNotice: null,
        returnFocus: null,
        tokenOpen: true,
        view: null,
      });
    case "editorClosed":
      return {
        ...state,
        dirty: false,
        returnFocus: { formId: action.formId },
        view: null,
      };
    case "dirtyChanged":
      return settle(state, { ...state, dirty: action.dirty });
    case "returnFocusRequested":
      return { ...state, returnFocus: { formId: action.formId } };
    case "viewOpened":
      return settle(state, { ...state, listNotice: null, view: action.view });
    case "viewSwitched":
      return settle(state, { ...state, dirty: false, view: action.view });
    case "formCreated":
      return { ...state, view: { form: action.form, type: "created" } };
    case "noticeSet":
      return settle(state, { ...state, listNotice: action.notice });
    default:
      return state;
  }
}
