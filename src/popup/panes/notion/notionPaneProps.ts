import type {
  HomeFocusRequest,
  NotionEditSection,
  PaneNavigator,
  PaneSurface,
} from "@/popup/panes";
import type { ClipTarget } from "@/popup/panes/notion/notionClipState";
import type { PopupPaneBaseProps } from "@/popup/panes/types";
import type { PopupRuntime } from "@/popup/runtime";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";

export type NotionClipNavigationGuard = (
  proceed: () => void,
  returnTo?: HTMLElement
) => void;

export type NotionPaneProps = PopupPaneBaseProps & {
  clipIntent?: HomeFocusRequest | null;
  clipTabId?: number | null;
  direct?: boolean;
  headingLevel?: 1 | 2;
  initialForm?: NotionForm;
  isActive?: boolean;
  onBack?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onEditForm?: (
    form: NotionForm,
    target: ClipTarget | null,
    section?: NotionEditSection
  ) => void;
  navigate: PaneNavigator;
  resumeTarget?: ClipTarget;
  navigationGuard?: React.RefObject<NotionClipNavigationGuard | null>;
  surface: PaneSurface;
};

export type NotionFormEditorProps = {
  form?: NotionForm;
  initialSection?: NotionEditSection;
  knownDestination?: NotionDatabaseOption;
  savedToken: string | null;
  stale: boolean;
  onReload: () => void;
  confirmDestinationChange: (proceed: () => void, description: string) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onOpenTokenSettings: () => void;
  onSaved: (forms: NotionForm[], focusId: string) => void;
  onTryClip?: () => void;
  runtime: PopupRuntime;
  tryClipDisabled?: boolean;
};
