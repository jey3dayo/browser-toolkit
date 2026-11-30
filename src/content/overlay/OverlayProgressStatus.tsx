import { ProgressStatus } from "@/components/shared/ProgressStatus";

type OverlayProgressStatusProps = {
  label: string;
  startedAt?: number;
};

export function OverlayProgressStatus(
  props: OverlayProgressStatusProps
): React.JSX.Element {
  return <ProgressStatus {...props} />;
}
