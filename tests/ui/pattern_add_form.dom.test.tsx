import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vite-plus/test";
import { PatternAddForm } from "@/components/shared/PatternAddForm";

describe("PatternAddForm", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function renderForm(
    overrides: Partial<React.ComponentProps<typeof PatternAddForm>>
  ) {
    act(() => {
      root.render(
        <PatternAddForm
          onSubmit={vi.fn()}
          onSubmitError={vi.fn()}
          onValueChange={vi.fn()}
          placeholder="example.com/*"
          value="example.com/*"
          {...overrides}
        />
      );
    });
  }

  async function submitForm() {
    const form = container.querySelector("form");
    if (!form) {
      throw new Error("Missing pattern form");
    }
    await act(async () => form.requestSubmit());
  }

  it.each([
    { mode: "asynchronous", submit: (error: Error) => Promise.reject(error) },
    {
      mode: "synchronous",
      submit: (error: Error) => {
        throw error;
      },
    },
  ])("reports $mode submit failures to the caller", async ({ submit }) => {
    const error = new Error("save failed");
    const onSubmitError = vi.fn();
    renderForm({ onSubmit: () => submit(error), onSubmitError });

    await submitForm();

    expect(onSubmitError).toHaveBeenCalledExactlyOnceWith(error);
  });

  it("does not submit while disabled", async () => {
    const onSubmit = vi.fn();
    renderForm({ disabled: true, onSubmit });

    await submitForm();

    expect(container.querySelector("button")?.disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("associates the visible validation error with the input", () => {
    const message = "Invalid pattern";
    renderForm({ errorMessage: message });

    const input = container.querySelector("input");
    const alert = container.querySelector('[role="alert"]');
    expect(input?.getAttribute("aria-invalid")).toBe("true");
    expect(alert?.textContent).toBe(message);
    expect(alert?.id).toBeTruthy();
    expect(input?.getAttribute("aria-describedby")).toBe(alert?.id);
  });
});
