import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { useEffect, useState } from "react";

const tabVariants = cva("", {
  variants: {
    variant: {
      default: null,
      nav: "nav-item",
    },
  },
});

export type TabsRootProps = React.ComponentProps<typeof BaseTabs.Root>;

export function TabsRoot(props: TabsRootProps): React.JSX.Element {
  return <BaseTabs.Root {...props} />;
}

export type TabsListProps = React.ComponentProps<typeof BaseTabs.List>;

export function TabsList(props: TabsListProps): React.JSX.Element {
  return <BaseTabs.List {...props} />;
}

export type TabsTabProps = Omit<
  React.ComponentProps<typeof BaseTabs.Tab>,
  "className"
> &
  VariantProps<typeof tabVariants> & {
    className?: string;
  };

export function TabsTab({
  className,
  variant,
  ...props
}: TabsTabProps): React.JSX.Element {
  return (
    <BaseTabs.Tab className={tabVariants({ className, variant })} {...props} />
  );
}

export type TabsPanelProps = Omit<
  React.ComponentProps<typeof BaseTabs.Panel>,
  "ref" | "tabIndex"
> & {
  dataPane?: string;
};

const TABBABLE_SELECTOR =
  'a[href], button, input, select, textarea, summary, [contenteditable="true"], [tabindex]';

function hasTabbableDescendant(panel: HTMLElement): boolean {
  return Array.from(
    panel.querySelectorAll<HTMLElement>(TABBABLE_SELECTOR)
  ).some(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled") &&
      !element.closest("[inert]") &&
      element.getClientRects().length > 0
  );
}

function useNeedsTabStop(panel: HTMLElement | null): boolean {
  const [needsStop, setNeedsStop] = useState(false);

  useEffect(() => {
    if (!panel) {
      return;
    }
    const update = () => {
      setNeedsStop(!(panel.hidden || hasTabbableDescendant(panel)));
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(panel, {
      attributeFilter: ["disabled", "hidden", "inert", "tabindex"],
      attributes: true,
      childList: true,
      subtree: true,
    });
    return () => {
      observer.disconnect();
    };
  }, [panel]);

  return needsStop;
}

export function TabsPanel({
  dataPane,
  value,
  ...props
}: TabsPanelProps): React.JSX.Element {
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);
  const needsStop = useNeedsTabStop(panel);
  return (
    <BaseTabs.Panel
      data-pane={dataPane ?? (typeof value === "string" ? value : undefined)}
      ref={setPanel}
      value={value}
      {...props}
      tabIndex={needsStop ? 0 : -1}
    />
  );
}
