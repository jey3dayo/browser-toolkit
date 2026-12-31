import { act } from "react";
import { describe, expect, it } from "vite-plus/test";
import { useNotionChips } from "@/popup/panes/notion/useNotionChips";
import type { PopupRuntime } from "@/popup/runtime";
import type {
  NotionDatabaseOption,
  NotionForm,
  NotionResolvedDestination,
} from "@/schemas/notion";
import { notionDestinationId } from "@/utils/notion_destination";
import { flush } from "../helpers/async";
import {
  CONNECTION_ID,
  DATABASE,
  deferred,
  dom,
  FORM,
  FORM_C,
  registerNotionPaneFixture,
  root,
  SECOND_FORM,
  SOURCE_A,
  SOURCE_B,
  SOURCE_C,
  testRuntime,
} from "./notion_pane_fixture";

registerNotionPaneFixture();

const NOTED_FORM: NotionForm = {
  ...FORM,
  dataSourceId: SOURCE_C,
  defaults: [
    ...FORM.defaults,
    { propertyId: "note", type: "rich_text", value: "メモ" },
  ],
  id: FORM_C,
};
const FORMS = [FORM, SECOND_FORM, NOTED_FORM];
const NAMES: Record<string, string> = {
  [SOURCE_A]: "記事一覧",
  [SOURCE_B]: "別の保存先",
  [SOURCE_C]: "メモ",
};

function resolved(...forms: NotionForm[]): NotionResolvedDestination[] {
  return forms.map(({ databaseId, dataSourceId }) => ({
    connectionId: CONNECTION_ID,
    databaseId,
    dataSourceId,
    label: NAMES[dataSourceId],
  }));
}

function answers(...forms: NotionForm[]) {
  return new Map(
    resolved(...forms).map((option) => [notionDestinationId(option), option])
  );
}

type State = {
  base: ReadonlyMap<string, NotionResolvedDestination> | undefined;
  requested: readonly NotionForm[];
  token: string;
};

function Harness({
  runtime,
  seen,
  state,
}: {
  runtime: PopupRuntime;
  seen: { current: string[] };
  state: State;
}): React.JSX.Element {
  const { options } = useNotionChips({
    baseComparisons: new Map(),
    baseOptions: state.base,
    clipUrl: "https://example.test/current",
    deciding: false,
    direct: true,
    form: FORM,
    loading: false,
    local: {
      connectionRevision: 0,
      forms: FORMS,
      lastFormId: FORM.id,
      siteForms: [],
      status: "ready",
      token: state.token,
    },
    requested: state.requested,
    resolvesAll: state.requested.length === FORMS.length,
    runtime,
    surface: "popup",
  });
  seen.current = [...(options?.values() ?? [])].map(({ label }) => label ?? "");
  return <div />;
}

async function show(
  runtime: PopupRuntime,
  seen: { current: string[] },
  state: State
): Promise<string[]> {
  await act(async () => {
    root.render(<Harness runtime={runtime} seen={seen} state={state} />);
    await flush(dom.window);
  });
  return [...seen.current].sort();
}

const TOKEN = "ntn_example_for_test";

describe("Notion chip answers", () => {
  function setup() {
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM.id,
      resolveDestinations: (pairs) =>
        pairs.map((pair) => ({ ...pair, label: NAMES[pair.dataSourceId] })),
    });
    return { runtime, seen: { current: [] as string[] } };
  }

  it.each([
    { name: "the form to open is read again", requested: [FORM] },
    { name: "another form is read", requested: [SECOND_FORM] },
  ])(
    "does not bring a destination back after the list left it out, while $name",
    async ({ requested }) => {
      const { runtime, seen } = setup();
      expect(
        await show(runtime, seen, {
          base: answers(FORM),
          requested: [FORM],
          token: TOKEN,
        })
      ).toEqual(["メモ", "別の保存先", "記事一覧"].sort());

      expect(
        await show(runtime, seen, {
          base: answers(FORM, SECOND_FORM),
          requested: FORMS,
          token: TOKEN,
        })
      ).toEqual(["別の保存先", "記事一覧"].sort());

      expect(
        await show(runtime, seen, {
          base: undefined,
          requested,
          token: TOKEN,
        })
      ).not.toContain("メモ");

      expect(
        await show(runtime, seen, {
          base: answers(...requested),
          requested,
          token: TOKEN,
        })
      ).not.toContain("メモ");
    }
  );

  it("keeps the answers for the current connection when an answer for a replaced token arrives late", async () => {
    const late = deferred<NotionDatabaseOption[]>();
    let lookups = 0;
    const { runtime } = testRuntime({
      forms: FORMS,
      lastFormId: FORM.id,
      resolveDestinations: (pairs) => {
        const named = pairs.map((pair) => ({
          ...pair,
          label: NAMES[pair.dataSourceId],
        }));
        lookups += 1;
        return lookups === 1 ? late.promise : named;
      },
    });
    const seen = { current: [] as string[] };
    await show(runtime, seen, {
      base: answers(FORM),
      requested: [FORM],
      token: TOKEN,
    });

    const current = await show(runtime, seen, {
      base: answers(FORM),
      requested: [FORM],
      token: "ntn_replaced_for_test",
    });
    expect(current).toEqual(["メモ", "別の保存先", "記事一覧"].sort());

    await act(async () => {
      late.complete(
        pairsFor(NOTED_FORM).map((pair) => ({ ...pair, label: "古いメモ" }))
      );
      await flush(dom.window);
    });
    expect([...seen.current].sort()).toEqual(current);
  });
});

function pairsFor(...forms: NotionForm[]) {
  return forms.map(({ databaseId, dataSourceId }) => ({
    databaseId: databaseId ?? DATABASE,
    dataSourceId,
  }));
}
