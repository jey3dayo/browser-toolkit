import { DndContext, type DragEndEvent } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { SortableList } from "@/components/SortableList";
import { t } from "@/i18n";
import { flush } from "../helpers/async";

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: vi.fn((props: ComponentProps<typeof actual.DndContext>) => (
      <actual.DndContext {...props} />
    )),
  };
});

vi.mock("@dnd-kit/sortable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/sortable")>();
  return { ...actual, useSortable: vi.fn(actual.useSortable) };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const ITEMS = [
  { id: "first", name: "状態" },
  { id: "second", name: "タグ" },
];

let container: HTMLDivElement;
let root: Root;

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      addEventListener: vi.fn(),
      matches,
      removeEventListener: vi.fn(),
    }))
  );
}

async function renderList(withLabels = false, onReorder = vi.fn()) {
  await act(async () => {
    root.render(
      <SortableList
        getHandleLabel={
          withLabels ? ({ name }) => `${name}の並び替え` : undefined
        }
        items={ITEMS}
        onReorder={onReorder}
      >
        {({ name }) => <span>{name}</span>}
      </SortableList>
    );
    await flush(window);
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(useSortable).mockClear();
  vi.mocked(DndContext).mockClear();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

describe("SortableList", () => {
  it("turns the row transition off when the user prefers reduced motion", async () => {
    stubReducedMotion(true);
    await renderList();
    const { calls } = vi.mocked(useSortable).mock;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(([options]) => options.transition === null)).toBe(true);
  });

  it("keeps the row transition when motion is allowed", async () => {
    stubReducedMotion(false);
    await renderList();
    const { calls } = vi.mocked(useSortable).mock;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(([options]) => options.transition !== null)).toBe(true);
  });

  it("names each handle after its row when labels are given", async () => {
    stubReducedMotion(false);
    await renderList(true);
    const labels = [...container.querySelectorAll("button")].map((button) =>
      button.getAttribute("aria-label")
    );
    expect(labels).toEqual(["状態の並び替え", "タグの並び替え"]);
  });

  it("falls back to the generic handle label", async () => {
    stubReducedMotion(false);
    await renderList();
    const labels = [...container.querySelectorAll("button")].map((button) =>
      button.getAttribute("aria-label")
    );
    expect(labels).toEqual(ITEMS.map(() => t("common.dragToReorder")));
  });

  it.each([
    { expected: [ITEMS[1], ITEMS[0]], targetId: "second" },
    { expected: null, targetId: "first" },
    { expected: null, targetId: null },
  ])(
    "persists a new order only after dropping onto a different row: $targetId",
    async ({ targetId, expected }) => {
      const onReorder = vi.fn();
      await renderList(false, onReorder);
      const onDragEnd = vi.mocked(DndContext).mock.lastCall?.[0].onDragEnd;
      if (!onDragEnd) {
        throw new Error("SortableList did not register a drop handler");
      }
      const event: DragEndEvent = {
        activatorEvent: new Event("pointerdown"),
        active: {
          data: { current: undefined },
          id: "first",
          rect: { current: { initial: null, translated: null } },
        },
        collisions: null,
        delta: { x: 0, y: 25 },
        over:
          targetId === null
            ? null
            : {
                data: { current: undefined },
                disabled: false,
                id: targetId,
                rect: new DOMRect(0, 25, 100, 25),
              },
      };

      onDragEnd(event);

      if (expected) {
        expect(onReorder).toHaveBeenCalledExactlyOnceWith(
          expected,
          event.active.id
        );
      } else {
        expect(onReorder).not.toHaveBeenCalled();
      }
    }
  );
});
