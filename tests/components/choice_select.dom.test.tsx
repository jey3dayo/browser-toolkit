import { act, useCallback, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { ChoiceSelect } from "@/components/shared/ChoiceSelect";
import { NOTION_OPTION_COLORS } from "@/schemas/notion";
import { flush } from "../helpers/async";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const OPTIONS = [
  { id: "red", name: "Red" },
  { id: "green", name: "Green" },
  { id: "blue", name: "Blue" },
];

function createLabel(name: string): string {
  return `「${name}」を追加`;
}

function removeLabel(name: string): string {
  return `${name}を外す`;
}

type Mode = "single" | "multiple";

function Harness({
  disabled,
  initialSingle = "",
  mode,
  onRequest,
  onSelect,
  required,
}: {
  disabled?: boolean;
  initialSingle?: string;
  mode: Mode;
  onRequest?: (name: string) => void;
  onSelect?: (value: string | string[] | null) => void;
  required?: boolean;
}): React.JSX.Element {
  const [single, setSingle] = useState(initialSingle);
  const [multi, setMulti] = useState<string[]>([]);
  const selectMulti = useCallback(
    (value: string[]) => {
      setMulti(value);
      onSelect?.(value);
    },
    [onSelect]
  );
  const selectSingle = useCallback(
    (value: string | null) => {
      setSingle(value ?? "");
      onSelect?.(value);
    },
    [onSelect]
  );
  const create = onRequest ? { getLabel: createLabel, onRequest } : undefined;
  if (mode === "multiple") {
    return (
      <ChoiceSelect
        create={create}
        disabled={disabled}
        emptyMessage="候補がありません"
        getRemoveLabel={removeLabel}
        id="field"
        multiple
        onSelect={selectMulti}
        options={OPTIONS}
        placeholder="検索"
        required={required}
        selected={multi}
      />
    );
  }
  return (
    <ChoiceSelect
      clearLabel="クリア"
      create={create}
      disabled={disabled}
      emptyMessage="候補がありません"
      id="field"
      onSelect={selectSingle}
      options={OPTIONS}
      placeholder="選択"
      required={required}
      selected={single}
      showLabel="開く"
    />
  );
}

let host: HTMLDivElement;
let root: Root;

async function render(element: React.JSX.Element): Promise<void> {
  await act(async () => {
    root.render(element);
    await flush(window);
  });
}

function getInput(): HTMLInputElement {
  const input = host.querySelector<HTMLInputElement>('[role="combobox"]');
  if (!input) {
    throw new Error("combobox input not found");
  }
  return input;
}

async function type(text: string): Promise<void> {
  const input = getInput();
  await act(async () => {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    setter?.call(input, text);
    input.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        data: text,
        inputType: "insertText",
      })
    );
    await flush(window);
  });
}

async function press(key: string): Promise<void> {
  await act(async () => {
    getInput().dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
    await flush(window);
  });
}

function getCreateRow(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(".mbu-choice-select-create");
}

function getRowTexts(): string[] {
  return Array.from(
    document.body.querySelectorAll<HTMLElement>(".mbu-select-item")
  ).map(
    (item) =>
      item.querySelector(".mbu-choice-select-create-label")?.textContent ??
      item.textContent ??
      ""
  );
}

describe("ChoiceSelect", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    document.body.innerHTML = "";
  });

  describe.each<Mode>(["single", "multiple"])("%s: aria-required", (mode) => {
    it("required のとき入力に aria-required を付け、ネイティブ required は付けない", async () => {
      await render(<Harness mode={mode} required />);
      expect(getInput().getAttribute("aria-required")).toBe("true");
      expect(getInput().hasAttribute("required")).toBe(false);
    });

    it("required 未指定のとき aria-required を出さない", async () => {
      await render(<Harness mode={mode} />);
      expect(getInput().hasAttribute("aria-required")).toBe(false);
    });
  });

  describe.each<Mode>(["single", "multiple"])("%s: 作成行", (mode) => {
    it("候補に無い名前を入力すると末尾に作成行が1つ出る", async () => {
      await render(<Harness mode={mode} onRequest={vi.fn()} />);
      await type("Gr");
      expect(getRowTexts()).toEqual(["Green", "「Gr」を追加"]);
      await type("  Violet  ");
      expect(getRowTexts()).toEqual(["「Violet」を追加"]);
      expect(document.body.textContent).not.toContain("候補がありません");
    });

    it("既存名と大文字小文字違いで一致するときは作成行を出さない", async () => {
      await render(<Harness mode={mode} onRequest={vi.fn()} />);
      await type(" gReen ");
      expect(getCreateRow()).toBeNull();
      expect(getRowTexts()).toEqual(["Green"]);
    });

    it("作成行を矢印で選んで Enter を押すと onRequest を1回だけ呼び、値は変えない", async () => {
      const onRequest = vi.fn();
      const onSelect = vi.fn();
      await render(
        <Harness mode={mode} onRequest={onRequest} onSelect={onSelect} />
      );
      await type("Violet");
      await press("Enter");
      expect(onRequest).toHaveBeenCalledTimes(1);
      expect(onRequest).toHaveBeenCalledWith("Violet");
      expect(onSelect).not.toHaveBeenCalled();
      expect(getInput().value).toBe("");
    });

    it("作成行のクリックで onRequest を1回だけ呼び、onSelect に番兵値を渡さない", async () => {
      const onRequest = vi.fn();
      const onSelect = vi.fn();
      await render(
        <Harness mode={mode} onRequest={onRequest} onSelect={onSelect} />
      );
      await type(" Violet ");
      const row = getCreateRow();
      await act(async () => {
        row?.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
        await flush(window);
      });
      await act(async () => {
        row?.click();
        await flush(window);
      });
      expect(onRequest).toHaveBeenCalledTimes(1);
      expect(onRequest).toHaveBeenCalledWith("Violet");
      expect(onSelect).not.toHaveBeenCalled();
    });

    it("既存候補に一致があるときは Enter で先頭の既存候補が選ばれる", async () => {
      const onRequest = vi.fn();
      const onSelect = vi.fn();
      await render(
        <Harness mode={mode} onRequest={onRequest} onSelect={onSelect} />
      );
      await type("Gr");
      await press("Enter");
      expect(onRequest).not.toHaveBeenCalled();
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith(
        mode === "multiple" ? ["green"] : "green"
      );
    });

    it("Escape と blur では onRequest を呼ばない", async () => {
      const onRequest = vi.fn();
      await render(<Harness mode={mode} onRequest={onRequest} />);
      await type("Violet");
      await press("Escape");
      await act(async () => {
        getInput().blur();
        await flush(window);
      });
      expect(onRequest).not.toHaveBeenCalled();
    });

    it("disabled のときは作成行を出さず onRequest を呼ばない", async () => {
      const onRequest = vi.fn();
      await render(<Harness disabled mode={mode} onRequest={onRequest} />);
      await type("Violet");
      await press("Enter");
      expect(getCreateRow()).toBeNull();
      expect(onRequest).not.toHaveBeenCalled();
    });

    it("create 未指定では作成行を出さず emptyMessage を出す", async () => {
      await render(<Harness mode={mode} />);
      await type("Violet");
      expect(getCreateRow()).toBeNull();
      expect(document.body.textContent).toContain("候補がありません");
    });
  });

  it("single: 選択済みの値は作成要求のあとも保たれる", async () => {
    const onRequest = vi.fn();
    await render(
      <Harness initialSingle="red" mode="single" onRequest={onRequest} />
    );
    expect(getInput().value).toBe("Red");
    await type("Redx");
    await press("Enter");
    expect(onRequest).toHaveBeenCalledWith("Redx");
    expect(getInput().value).toBe("Red");
  });

  it("single: 作成行がある状態でも Escape で入力が選択済みの名前に戻る", async () => {
    await render(
      <Harness initialSingle="red" mode="single" onRequest={vi.fn()} />
    );
    await type("Redx");
    await press("Escape");
    await act(async () => {
      getInput().blur();
      await flush(window);
    });
    expect(getInput().value).toBe("Red");
  });

  it("single: 外から選択が変わると入力もその名前に追従する", async () => {
    const element = (selected: string) => (
      <ChoiceSelect
        clearLabel="クリア"
        create={{ getLabel: createLabel, onRequest: vi.fn() }}
        emptyMessage="候補がありません"
        id="field"
        onSelect={vi.fn()}
        options={OPTIONS}
        placeholder="選択"
        selected={selected}
        showLabel="開く"
      />
    );
    await render(element("red"));
    expect(getInput().value).toBe("Red");
    await render(element("blue"));
    expect(getInput().value).toBe("Blue");
  });

  describe("option colors", () => {
    const COLORED = NOTION_OPTION_COLORS.map((color) => ({
      color,
      id: color,
      name: color,
    }));

    function chipColors(): (string | null)[] {
      return Array.from(host.querySelectorAll<HTMLElement>(".chip-option")).map(
        (chip) => chip.getAttribute("data-option-color")
      );
    }

    it("multiple: 選択済みチップが 10 色それぞれの色属性を持つ", async () => {
      await render(
        <ChoiceSelect
          emptyMessage="候補がありません"
          getRemoveLabel={removeLabel}
          id="field"
          multiple
          onSelect={vi.fn()}
          options={COLORED}
          placeholder="検索"
          selected={COLORED.map(({ id }) => id)}
        />
      );
      expect(chipColors()).toEqual([...NOTION_OPTION_COLORS]);
      expect(host.querySelector(".chip-soft")).toBeNull();
    });

    it("multiple: 色のない選択肢は default として扱う", async () => {
      await render(
        <ChoiceSelect
          emptyMessage="候補がありません"
          getRemoveLabel={removeLabel}
          id="field"
          multiple
          onSelect={vi.fn()}
          options={OPTIONS}
          placeholder="検索"
          selected={["blue"]}
        />
      );
      expect(chipColors()).toEqual(["default"]);
    });

    it("single: 候補の先頭に同じ色のドットを出す", async () => {
      await render(
        <ChoiceSelect
          clearLabel="クリア"
          emptyMessage="候補がありません"
          id="field"
          onSelect={vi.fn()}
          options={COLORED}
          placeholder="選択"
          selected=""
          showLabel="開く"
        />
      );
      await type("");
      await press("ArrowDown");
      const dots = Array.from(
        document.body.querySelectorAll<HTMLElement>(
          ".mbu-select-item .option-dot"
        )
      ).map((dot) => dot.getAttribute("data-option-color"));
      expect(dots).toEqual([...NOTION_OPTION_COLORS]);
    });

    it("single: valuePill のときだけ選択済みの値を色付きのピルで重ねる", async () => {
      const element = (valuePill: boolean) => (
        <ChoiceSelect
          clearLabel="クリア"
          emptyMessage="候補がありません"
          id="field"
          onSelect={vi.fn()}
          options={COLORED}
          placeholder="選択"
          selected="green"
          showLabel="開く"
          valuePill={valuePill}
        />
      );
      await render(element(false));
      expect(host.querySelector(".mbu-choice-select-pill")).toBeNull();
      await render(element(true));
      const pill = host.querySelector(".mbu-choice-select-pill");
      expect(pill?.getAttribute("data-option-color")).toBe("green");
      expect(pill?.getAttribute("aria-hidden")).toBe("true");
      expect(pill?.textContent).toBe("green");
      expect(getInput().value).toBe("green");
    });

    it("single: valuePill でも未選択ならピルを出さない", async () => {
      await render(
        <ChoiceSelect
          clearLabel="クリア"
          emptyMessage="候補がありません"
          id="field"
          onSelect={vi.fn()}
          options={COLORED}
          placeholder="選択"
          selected=""
          showLabel="開く"
          valuePill
        />
      );
      expect(host.querySelector(".mbu-choice-select-pill")).toBeNull();
    });
  });
});
