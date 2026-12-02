import { Hint } from "@/components/shared/Typography";
import type { NotionDatabaseOption, NotionForm } from "@/schemas/notion";
import {
  formDestinationSummary,
  formDestinationSummaryWithoutClipAction,
  sharedDestinationDetail,
} from "./destinationLabel";

type NotionFormSummaryProps = {
  comparison?: string;
  destination?: NotionDatabaseOption;
  detailId: string;
  form: NotionForm;
  sharesDestination: boolean;
};

export function NotionFormSummary({
  comparison,
  destination,
  detailId,
  form,
  sharesDestination,
}: NotionFormSummaryProps): React.JSX.Element {
  if (!sharesDestination) {
    return <Hint>{formDestinationSummary(destination, form, comparison)}</Hint>;
  }
  return (
    <>
      <Hint id={detailId}>{sharedDestinationDetail(form)}</Hint>
      <Hint>
        {formDestinationSummaryWithoutClipAction(destination, form, comparison)}
      </Hint>
    </>
  );
}
