import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@/components/shared/Button";
import { ButtonRow, Stack } from "@/components/shared/Layout";
import { t } from "@/i18n";

const meta = {
  component: Button,
  tags: ["test"],
  title: "Components/Shared/Button",
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

const actions = [
  ["primary", "common.save"],
  ["outline", "common.cancel"],
  ["ghost", "common.edit"],
  ["danger", "common.delete"],
] as const;

export const States: Story = {
  render: () => (
    <Stack>
      {(["default", "small"] as const).map((size) => (
        <Stack key={size} spacing="small">
          {[false, true].map((disabled) => (
            <ButtonRow key={String(disabled)}>
              {actions.map(([variant, label]) => (
                <Button
                  disabled={disabled}
                  key={variant}
                  size={size}
                  type="button"
                  variant={variant}
                >
                  {t(label)}
                </Button>
              ))}
            </ButtonRow>
          ))}
        </Stack>
      ))}
    </Stack>
  ),
};
