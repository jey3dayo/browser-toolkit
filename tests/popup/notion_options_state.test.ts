import { describe, expect, it } from "vitest";
import {
  initialNotionOptionsState,
  type NotionOptionsAction,
  notionOptionsReducer,
} from "@/popup/panes/notion/notionOptionsState";
import type {
  OptionsView,
  resolveNotionFocusRequest,
} from "@/popup/panes/notion/notionOptionsView";
import type { NotionForm } from "@/schemas/notion";

const FORM: NotionForm = {
  clipAction: "bookmark",
  databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
  dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
  defaults: [],
  detectExistingPages: false,
  id: "b7c65d60-0c76-4482-b715-2a42e98070fe",
  revision: 1,
  schemaVersion: 2,
};

function run(
  actions: NotionOptionsAction[],
  from = initialNotionOptionsState
): typeof initialNotionOptionsState {
  return actions.reduce(notionOptionsReducer, from);
}

function requested(
  value: ReturnType<typeof resolveNotionFocusRequest>
): NotionOptionsAction {
  return { requested: value, type: "focusRequested" };
}

describe("notionOptionsReducer の遷移", () => {
  it("focusRequested は dirty / returnFocus / 一覧通知 / 画面 / フォーカス先を一括で更新する", () => {
    const dirty = run([
      { dirty: true, type: "dirtyChanged" },
      { formId: FORM.id, type: "returnFocusRequested" },
      { notice: "savedReopenPopup", type: "noticeSet" },
    ]);
    const view: OptionsView = { type: "new" };

    const next = run(
      [requested({ focus: "notion-token", notice: null, view })],
      dirty
    );

    expect(next).toMatchObject({
      dirty: false,
      focusTarget: "notion-token",
      listNotice: null,
      newFormKey: 1,
      returnFocus: null,
      tokenOpen: true,
      view,
    });
    expect(next.view).toBe(view);
  });

  it("focusRequested は新規画面以外では newFormKey を進めず、トークン以外では tokenOpen を保つ", () => {
    const next = run([
      requested({
        focus: "notion-forms",
        notice: "editFormMissing",
        view: null,
      }),
    ]);

    expect(next).toMatchObject({
      focusTarget: "notion-forms",
      listNotice: "editFormMissing",
      newFormKey: 0,
      tokenOpen: null,
      view: null,
    });
  });

  it("tokenSettled は未決定のときだけ トークン有無の逆を tokenOpen にする", () => {
    const settled = run([{ hasToken: false, type: "tokenSettled" }]);
    expect(settled.tokenOpen).toBe(true);

    const toggled = run([{ type: "tokenToggled" }], settled);
    expect(toggled.tokenOpen).toBe(false);
    expect(
      run([{ hasToken: false, type: "tokenSettled" }], toggled).tokenOpen
    ).toBe(false);
    expect(run([{ hasToken: true, type: "tokenSettled" }]).tokenOpen).toBe(
      false
    );
  });

  it("tokenToggled は未決定から開く", () => {
    expect(run([{ type: "tokenToggled" }]).tokenOpen).toBe(true);
  });

  it("tokenSettingsOpened は画面と通知を閉じ、トークン設定を開いてフォーカスを依頼する", () => {
    const before = run([
      { type: "viewOpened", view: { type: "new" } },
      { dirty: true, type: "dirtyChanged" },
      { formId: FORM.id, type: "returnFocusRequested" },
      { notice: "savedReopenPopup", type: "noticeSet" },
    ]);

    expect(run([{ type: "tokenSettingsOpened" }], before)).toMatchObject({
      dirty: false,
      focusTarget: "notion-token",
      listNotice: null,
      returnFocus: null,
      tokenOpen: true,
      view: null,
    });
  });

  it("editorClosed は画面を閉じ、dirty を下ろして戻り先フォーカスを記録する", () => {
    const before = run([
      { type: "viewOpened", view: { type: "new" } },
      { dirty: true, type: "dirtyChanged" },
    ]);

    expect(
      run([{ formId: FORM.id, type: "editorClosed" }], before)
    ).toMatchObject({
      dirty: false,
      returnFocus: { formId: FORM.id },
      view: null,
    });
  });

  it("画面開始は一覧通知を消し dirty には触れず、画面切替は dirty を下ろし一覧通知に触れない", () => {
    const base = run([
      { dirty: true, type: "dirtyChanged" },
      { notice: "savedReopenPopup", type: "noticeSet" },
    ]);
    const view: OptionsView = { form: FORM, type: "clip" };

    const opened = run([{ type: "viewOpened", view }], base);
    expect(opened).toMatchObject({ dirty: true, listNotice: null, view });
    expect(opened.view).toBe(view);

    const switched = run([{ type: "viewSwitched", view }], base);
    expect(switched).toMatchObject({
      dirty: false,
      listNotice: "savedReopenPopup",
      view,
    });
    expect(switched.view).toBe(view);
  });

  it("formCreated は作成完了画面へ切り替える", () => {
    expect(run([{ form: FORM, type: "formCreated" }]).view).toEqual({
      form: FORM,
      type: "created",
    });
  });

  it("focusHandled はフォーカス依頼を消す", () => {
    const before = run([{ type: "tokenSettingsOpened" }]);
    expect(run([{ type: "focusHandled" }], before).focusTarget).toBeNull();
  });
});

describe("notionOptionsReducer の同一参照の契約", () => {
  const settled = run([
    { hasToken: true, type: "tokenSettled" },
    { dirty: true, type: "dirtyChanged" },
    { notice: "editFormMissing", type: "noticeSet" },
  ]);

  it.each<[string, NotionOptionsAction]>([
    ["dirty が同値", { dirty: true, type: "dirtyChanged" }],
    ["tokenOpen が決定済み", { hasToken: false, type: "tokenSettled" }],
    ["focusTarget が既に空", { type: "focusHandled" }],
    ["一覧通知が同値", { notice: "editFormMissing", type: "noticeSet" }],
  ])(
    "同一参照の契約: %s のときは同じ state 参照を返す（React が子の再描画を省けるように。pane 関数自体は実行され得る）",
    (_, action) => {
      expect(notionOptionsReducer(settled, action)).toBe(settled);
    }
  );

  it("同一参照の契約: 初期状態への一覧通知クリアも同じ state 参照を返す", () => {
    expect(
      notionOptionsReducer(initialNotionOptionsState, {
        notice: null,
        type: "noticeSet",
      })
    ).toBe(initialNotionOptionsState);
  });

  it("returnFocus は同じ formId でも毎回新しいオブジェクトにする（再フォーカス effect が参照の変化で再発火するため）", () => {
    const first = run([{ formId: FORM.id, type: "returnFocusRequested" }]);
    const second = run(
      [{ formId: FORM.id, type: "returnFocusRequested" }],
      first
    );
    expect(second.returnFocus).toEqual(first.returnFocus);
    expect(second.returnFocus).not.toBe(first.returnFocus);

    const closed = run([{ formId: FORM.id, type: "editorClosed" }], first);
    expect(closed.returnFocus).not.toBe(first.returnFocus);
  });
});
