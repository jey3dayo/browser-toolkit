import { t } from "@/i18n";

export function NotionHeldBody({
  children,
  held,
}: {
  children: React.ReactNode;
  held: boolean;
}): React.JSX.Element {
  if (!held) {
    return <>{children}</>;
  }
  return (
    <>
      <span className="mbu-visually-hidden" role="status">
        {t("notionPane.loading")}
      </span>
      <div aria-busy="true" className="card-stack notion-clip-held" inert>
        {children}
      </div>
    </>
  );
}
