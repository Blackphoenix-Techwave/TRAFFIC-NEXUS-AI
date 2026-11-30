import { Header } from "@/ui/layout/header";
import { PageLayout } from "@/ui/layout/layouts";
import { NoNavLink } from "./no-nav-link";
import { SCREEN_STRINGS } from "./strings";
import { ViewSwitch, type View } from "./view-switch";
const S = SCREEN_STRINGS.staff;
export function StaffScreen({
  view,
  onViewChange,
}: {
  view: View;
  onViewChange: (v: View) => void;
}) {
  return (
    <PageLayout header={<Header title={S.title} pathname="/staff" linkComponent={NoNavLink} />}>
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
        <ViewSwitch view={view} onChange={onViewChange} />
        <h2 className="text-h2 font-semibold">{S.heading}</h2>
        <p className="text-body-sm text-muted-foreground">{S.empty}</p>
      </div>
    </PageLayout>
  );
}
