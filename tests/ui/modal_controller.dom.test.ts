import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { activateModal, type DeactivateModal } from "@/ui/modal-controller";

type Setup = {
  buttons: HTMLButtonElement[];
  shadow: ShadowRoot;
};

function setup(count: number): Setup {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });
  const buttons = Array.from({ length: count }, () => {
    const button = document.createElement("button");
    shadow.appendChild(button);
    return button;
  });
  return { buttons, shadow };
}

describe("modal-controller cycleFocus", () => {
  let deactivate: DeactivateModal | null = null;

  afterEach(() => {
    deactivate?.();
    deactivate = null;
    document.body.innerHTML = "";
  });

  it("Tab from outside the focusables focuses the first one", () => {
    const { shadow, buttons } = setup(3);
    deactivate = activateModal({
      getActiveElement: () => shadow.activeElement,
      getFocusables: () => buttons,
      onClose: vi.fn(),
    });

    window.dispatchEvent(
      new KeyboardEvent("keydown", { cancelable: true, key: "Tab" })
    );

    expect(shadow.activeElement).toBe(buttons[0]);
  });

  it("Shift+Tab from outside the focusables focuses the last one", () => {
    const { shadow, buttons } = setup(3);
    deactivate = activateModal({
      getActiveElement: () => shadow.activeElement,
      getFocusables: () => buttons,
      onClose: vi.fn(),
    });

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        cancelable: true,
        key: "Tab",
        shiftKey: true,
      })
    );

    expect(shadow.activeElement).toBe(buttons.at(-1));
  });

  it("Tab from inside cycles forward and wraps to the first", () => {
    const { shadow, buttons } = setup(3);
    buttons.at(-1)?.focus();
    deactivate = activateModal({
      getActiveElement: () => shadow.activeElement,
      getFocusables: () => buttons,
      onClose: vi.fn(),
    });

    window.dispatchEvent(
      new KeyboardEvent("keydown", { cancelable: true, key: "Tab" })
    );

    expect(shadow.activeElement).toBe(buttons[0]);
  });

  it("wraps backward from the first control to the last", () => {
    const { shadow, buttons } = setup(3);
    buttons[0]?.focus();
    deactivate = activateModal({
      getActiveElement: () => shadow.activeElement,
      getFocusables: () => buttons,
      onClose: vi.fn(),
    });

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        cancelable: true,
        key: "Tab",
        shiftKey: true,
      })
    );

    expect(shadow.activeElement).toBe(buttons.at(-1));
  });

  it("keeps Tab from moving to the page even when the modal has no controls", () => {
    const onClose = vi.fn();
    deactivate = activateModal({
      getActiveElement: () => null,
      getFocusables: () => [],
      onClose,
    });

    const tab = new KeyboardEvent("keydown", { cancelable: true, key: "Tab" });
    window.dispatchEvent(tab);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(tab.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("cancels opted-in defaults and keeps keyup and keypress inside the modal", () => {
    deactivate = activateModal({
      getActiveElement: () => null,
      getFocusables: () => [],
      onClose: vi.fn(),
      preventDefaultKeys: ["ArrowDown"],
    });

    const down = new KeyboardEvent("keydown", {
      cancelable: true,
      key: "ArrowDown",
    });
    const other = new KeyboardEvent("keydown", { cancelable: true, key: "a" });
    const page = vi.fn();
    document.addEventListener("keyup", page);
    document.addEventListener("keypress", page);
    try {
      window.dispatchEvent(down);
      window.dispatchEvent(other);
      document.body.dispatchEvent(
        new KeyboardEvent("keyup", { bubbles: true, key: "a" })
      );
      document.body.dispatchEvent(
        new KeyboardEvent("keypress", { bubbles: true, key: "a" })
      );

      expect(down.defaultPrevented).toBe(true);
      expect(other.defaultPrevented).toBe(false);
      expect(page).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keyup", page);
      document.removeEventListener("keypress", page);
    }
  });
});
