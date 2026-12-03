import { t } from "@/i18n";

export function NotionHeldBody({
  children,
  held,
}: {
  children: React.ReactNode;
  held: boolean;
}): React.JSX.Element {
  return (
    <>
      {held ? (
        <span className="mbu-visually-hidden" role="status">
          {t("notionPane.loading")}
        </span>
      ) : null}
      <div
        aria-busy={held || undefined}
        className="card-stack notion-clip-body"
        data-held={held || undefined}
        inert={held}
      >
        {children}
      </div>
    </>
  );
}
