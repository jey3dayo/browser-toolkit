import { Result } from "@praha/byethrow";
import type { JSDOM } from "jsdom";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { safeParse } from "valibot";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import {
  useFormsIgnoringOrder,
  useNotionFormOrder,
} from "@/popup/panes/notion/useNotionFormOrder";
import { useNotionSettings } from "@/popup/panes/notion/useNotionSettings";
import type { PopupRuntime } from "@/popup/runtime";
import { createStoryPopupRuntime } from "@/popup/storybook/createStoryPopupRuntime";
import {
  type NotionError,
  type NotionForm,
  NotionRequestSchema,
} from "@/schemas/notion";
import { flush } from "../helpers/async";
import { createPopupDom } from "../helpers/popupDom";

const FIRST: NotionForm = {
  clipAction: "bookmark",
  databaseId: "295ea6a4-eaa8-4aac-836e-70f58b27a4a4",
  dataSourceId: "7a0f31ae-5cca-42d9-9ef5-0235c21b9508",
  defaults: [],
  detectExistingPages: false,
  id: "b7c65d60-0c76-4482-b715-2a42e98070fe",
  revision: 1,
  schemaVersion: 2,
};
const SECOND: NotionForm = {
  ...FIRST,
  id: "eccd903e-f9c8-4398-92d4-6953a22f27a2",
};
const THIRD: NotionForm = {
  ...FIRST,
  id: "0d4b7a55-7a1e-4f0c-9d0b-3f1f5f6f7a10",
};

type OrderResponse = Result.Result<NotionForm[], NotionError>;
type Screen = {
  error: NotionError | null;
  forms: NotionForm[] | null;
  reloadForms: () => void;
  reorder: (forms: NotionForm[]) => Promise<void>;
};

let dom: JSDOM;
let root: Root;
let screen: Screen;
let sentOrders: string[][];
let pendingResponses: Array<(response: OrderResponse) => void>;

function testRuntime(forms: NotionForm[]): PopupRuntime {
  const base = createStoryPopupRuntime({
    local: { notionApiToken: "ntn_example_for_test", notionForms: forms },
  });
  function send<TRequest, TResponse>(
    request: TRequest
  ): Promise<Result.Result<TResponse, string>>;
  async function send(
    request: unknown
  ): Promise<Result.Result<unknown, string>> {
    const parsed = safeParse(NotionRequestSchema, request);
    if (!parsed.success) {
      return Result.fail("Unexpected test request");
    }
    if (parsed.output.action === "notionReadForms") {
      const stored = await base.storageLocalGet(["notionForms"]);
      return Result.succeed(
        Result.isSuccess(stored)
          ? Result.succeed(stored.value.notionForms ?? [])
          : stored
      );
    }
    if (
      parsed.output.action === "notionMutateForm" &&
      parsed.output.mutation.operation === "reorder"
    ) {
      sentOrders.push(parsed.output.mutation.formIds);
      return Result.succeed(
        await new Promise<OrderResponse>((resolve) => {
          pendingResponses.push(resolve);
        })
      );
    }
    return Result.fail("Unexpected test request");
  }
  return { ...base, sendMessageToBackground: send };
}

function OrderScreen({ runtime }: { runtime: PopupRuntime }): null {
  const { forms, reload, setForms, showForms } = useNotionSettings(runtime);
  const order = useNotionFormOrder({
    forms,
    reload,
    runtime,
    setForms,
    showForms,
  });
  screen = { ...order, forms };
  return null;
}

async function renderOrderScreen(runtime: PopupRuntime) {
  await act(async () => {
    root.render(<OrderScreen runtime={runtime} />);
    await flush(dom.window);
  });
}

async function reorder(forms: NotionForm[]) {
  await act(async () => {
    screen.reorder(forms);
    await flush(dom.window);
  });
}

async function respond(response: OrderResponse) {
  await act(async () => {
    pendingResponses.shift()?.(response);
    await flush(dom.window);
  });
}

beforeEach(() => {
  dom = createPopupDom("chrome-extension://test/options.html#pane-notion");
  sentOrders = [];
  pendingResponses = [];
  vi.stubGlobal("window", dom.window);
  vi.stubGlobal("document", dom.window.document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const mount = dom.window.document.getElementById("root");
  if (!mount) {
    throw new Error("Missing mount");
  }
  root = createRoot(mount);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  vi.unstubAllGlobals();
  dom.window.close();
});

describe("Notion form order", () => {
  it("shows the new order before the background answers and sends the form ids in that order", async () => {
    const runtime = testRuntime([FIRST, SECOND, THIRD]);
    await renderOrderScreen(runtime);

    await reorder([THIRD, FIRST, SECOND]);
    expect(screen.forms).toEqual([THIRD, FIRST, SECOND]);
    expect(sentOrders).toEqual([[THIRD.id, FIRST.id, SECOND.id]]);

    await runtime.storageLocalSet({ notionForms: [THIRD, FIRST, SECOND] });
    await respond(Result.succeed([THIRD, FIRST, SECOND]));
    expect(screen.forms).toEqual([THIRD, FIRST, SECOND]);
    expect(screen.error).toBeNull();
  });

  it("puts the previous order back when the order is rejected and shows the stored forms after a reload", async () => {
    const runtime = testRuntime([FIRST, SECOND, THIRD]);
    await renderOrderScreen(runtime);
    await runtime.storageLocalSet({ notionForms: [FIRST, SECOND] });

    await reorder([THIRD, FIRST, SECOND]);
    await respond(Result.fail({ kind: "stale-form" }));
    expect(screen.forms).toEqual([FIRST, SECOND, THIRD]);
    expect(screen.error).toEqual({ kind: "stale-form" });

    await act(async () => {
      screen.reloadForms();
      await flush(dom.window);
    });
    expect(screen.forms).toEqual([FIRST, SECOND]);
    expect(screen.error).toBeNull();
  });

  it("keeps showing the last of two overlapping orders when the first answer arrives", async () => {
    const runtime = testRuntime([FIRST, SECOND, THIRD]);
    await renderOrderScreen(runtime);

    await reorder([SECOND, FIRST, THIRD]);
    await reorder([SECOND, THIRD, FIRST]);
    await respond(Result.succeed([SECOND, FIRST, THIRD]));
    expect(screen.forms).toEqual([SECOND, THIRD, FIRST]);

    await runtime.storageLocalSet({ notionForms: [SECOND, THIRD, FIRST] });
    await respond(Result.succeed([SECOND, THIRD, FIRST]));
    expect(screen.forms).toEqual([SECOND, THIRD, FIRST]);
    expect(screen.error).toBeNull();
  });

  it("returns to the order that was stored last when a later order fails", async () => {
    const runtime = testRuntime([FIRST, SECOND, THIRD]);
    await renderOrderScreen(runtime);

    await reorder([SECOND, FIRST, THIRD]);
    await reorder([SECOND, THIRD, FIRST]);
    await respond(Result.succeed([SECOND, FIRST, THIRD]));
    await respond(Result.fail({ kind: "storage" }));
    expect(screen.forms).toEqual([SECOND, FIRST, THIRD]);
    expect(screen.error).toEqual({ kind: "storage" });
  });
});

it("keeps destination inputs stable through reordering and refreshes them after an edit", () => {
  const observe = vi.fn<(forms: NotionForm[] | null) => void>();
  function DestinationInputs({ forms }: { forms: NotionForm[] }): null {
    observe(useFormsIgnoringOrder(forms));
    return null;
  }

  const initial = [FIRST, SECOND];
  act(() => root.render(<DestinationInputs forms={initial} />));
  expect(observe).toHaveBeenLastCalledWith(initial);

  act(() => root.render(<DestinationInputs forms={[SECOND, FIRST]} />));
  expect(observe.mock.lastCall?.[0]).toBe(initial);

  const edited = [
    { ...SECOND, clipAction: "webpage-content" } satisfies NotionForm,
    FIRST,
  ];
  act(() => root.render(<DestinationInputs forms={edited} />));
  expect(observe.mock.lastCall?.[0]).toBe(edited);
});
