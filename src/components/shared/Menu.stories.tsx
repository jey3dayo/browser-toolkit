import type { Meta, StoryObj } from "@storybook/react-vite";
import { useCallback, useState } from "react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
  MenuTrigger,
} from "@/components/shared/Menu";

function MenuStory(): React.JSX.Element {
  const [required, setRequired] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [picked, setPicked] = useState("未選択");
  const pickMemo = useCallback(() => setPicked("メモ"), []);
  const pickDate = useCallback(() => setPicked("日付"), []);

  return (
    <div style={{ minHeight: 240, padding: 16 }}>
      <Menu>
        <MenuTrigger aria-label="項目の設定" size="small" variant="outline">
          設定
        </MenuTrigger>
        <MenuPopup align="start">
          <MenuCheckboxItem
            checked={required}
            closeOnClick={false}
            onCheckedChange={setRequired}
          >
            必須
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={hidden}
            closeOnClick={false}
            onCheckedChange={setHidden}
          >
            クリップ画面で非表示
          </MenuCheckboxItem>
          <MenuSeparator />
          <MenuItem icon="pencil">値を編集</MenuItem>
          <MenuSubmenu>
            <MenuSubmenuTrigger icon="replace">
              別のフィールドに差し替え
            </MenuSubmenuTrigger>
            <MenuPopup align="start" side="right">
              <MenuItem icon="text" onClick={pickMemo}>
                メモ
              </MenuItem>
              <MenuItem icon="calendar" onClick={pickDate}>
                日付
              </MenuItem>
            </MenuPopup>
          </MenuSubmenu>
          <MenuItem disabled icon="close">
            フィールドを外す
          </MenuItem>
        </MenuPopup>
      </Menu>
      <p data-testid="picked">{picked}</p>
    </div>
  );
}

const meta = {
  component: MenuStory,
  tags: ["test"],
  title: "Components/Menu",
} satisfies Meta<typeof MenuStory>;

export default meta;
type Story = StoryObj<typeof meta>;

async function openMenu(canvasElement: HTMLElement) {
  const trigger = within(canvasElement).getByRole("button", {
    name: "項目の設定",
  });
  await userEvent.click(trigger);
  return within(canvasElement.ownerDocument.body);
}

export const Items: Story = {
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const page = await openMenu(canvasElement);
    const required = await page.findByRole("menuitemcheckbox", {
      name: "必須",
    });
    const hidden = page.getByRole("menuitemcheckbox", {
      name: "クリップ画面で非表示",
    });
    await expect(required).toHaveAttribute("aria-checked", "false");
    await expect(hidden).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByRole("menuitem", { name: "値を編集" })
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "フィールドを外す" })
    ).toHaveAttribute("aria-disabled", "true");
  },
};

export const CheckedItems: Story = {
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const page = await openMenu(canvasElement);
    const required = await page.findByRole("menuitemcheckbox", {
      name: "必須",
    });
    await userEvent.click(required);
    await expect(required).toHaveAttribute("aria-checked", "true");
    await expect(
      page.getByRole("menuitemcheckbox", { name: "必須" })
    ).toBeVisible();
  },
};

export const Submenu: Story = {
  globals: { theme: "dark" },
  play: async ({ canvasElement }) => {
    const page = await openMenu(canvasElement);
    await userEvent.click(
      await page.findByRole("menuitem", { name: "別のフィールドに差し替え" })
    );
    await userEvent.click(await page.findByRole("menuitem", { name: "日付" }));
    await waitFor(() =>
      expect(within(canvasElement).getByTestId("picked")).toHaveTextContent(
        "日付"
      )
    );
    await waitFor(() => expect(page.queryByRole("menu")).toBeNull());
  },
};

export const SubmenuOpen: Story = {
  globals: { theme: "light" },
  play: async ({ canvasElement }) => {
    const page = await openMenu(canvasElement);
    await userEvent.click(
      await page.findByRole("menuitem", { name: "別のフィールドに差し替え" })
    );
    await expect(
      await page.findByRole("menuitem", { name: "メモ" })
    ).toBeVisible();
  },
};
