import { useCallback } from "react";
import { Button } from "@/components/shared/Button";
import { Form } from "@/components/shared/Form";
import { Input } from "@/components/shared/Input";
import { RowBetween } from "@/components/shared/Layout";
import { Textarea } from "@/components/shared/Textarea";
import { t } from "@/i18n";

export function TemplateEditForm(props: {
  titleInput: string;
  contentInput: string;
  isSaving: boolean;
  onTitleInputChange: (value: string) => void;
  onContentInputChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}): React.JSX.Element {
  const { onContentInputChange } = props;

  const handleContentChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) =>
      onContentInputChange(e.target.value),
    [onContentInputChange]
  );

  return (
    <Form onFormSubmit={props.onSave} variant="stack">
      <Input
        data-testid="template-title-input"
        disabled={props.isSaving}
        onValueChange={props.onTitleInputChange}
        placeholder={t("templatesPane.titlePlaceholder")}
        type="text"
        value={props.titleInput}
        variant="pattern"
      />
      <Textarea
        data-testid="template-content-input"
        disabled={props.isSaving}
        onChange={handleContentChange}
        placeholder={t("templatesPane.contentPlaceholder")}
        rows={4}
        value={props.contentInput}
        variant="pattern"
      />
      <RowBetween>
        <Button
          data-testid="save-template"
          disabled={props.isSaving}
          onClick={props.onSave}
          type="button"
          variant="ghost"
        >
          {t("common.save")}
        </Button>
        <Button
          data-testid="cancel-edit"
          disabled={props.isSaving}
          onClick={props.onCancel}
          type="button"
          variant="ghost"
        >
          {t("common.cancel")}
        </Button>
      </RowBetween>
    </Form>
  );
}
