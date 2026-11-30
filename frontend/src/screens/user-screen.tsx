import { MapPanel } from "@/map";
import { MapBottomSheet } from "@/ui/components/map-bottom-sheet";
import { Header } from "@/ui/layout/header";
import { DesktopLayout, MapLayout } from "@/ui/layout/layouts";
import { SidePanel } from "@/ui/layout/side-panel";
import { TabBar } from "@/ui/layout/tab-bar";
import { TopBar } from "@/ui/layout/top-bar";
import { NoNavLink } from "./no-nav-link";
import { SCREEN_STRINGS } from "./strings";
import { ViewSwitch, type View } from "./view-switch";
const S = SCREEN_STRINGS.user;
interface Props {
  desktop: boolean;
  view: View;
  onViewChange: (v: View) => void;
}
export function UserScreen({ desktop, view, onViewChange }: Props) {
  const switcher = <ViewSwitch view={view} onChange={onViewChange} />;
  if (desktop) {
    return (
      <DesktopLayout
        topBar={<TopBar pathname="/" linkComponent={NoNavLink} />}
        sidePanel={
          <SidePanel>
            {switcher}
            <p className="text-body-sm text-muted-foreground">{S.sheetEmpty}</p>
          </SidePanel>
        }
      >
        <MapPanel className="h-full" />
      </DesktopLayout>
    );
  }
  return (
    <MapLayout
      header={<Header pathname="/" linkComponent={NoNavLink} />}
      search={switcher}
      tabBar={<TabBar pathname="/" linkComponent={NoNavLink} />}
    >
      <MapPanel className="h-full" />
      <MapBottomSheet title={S.sheetTitle}>
        <p className="px-4 text-body-sm text-muted-foreground">{S.sheetEmpty}</p>
      </MapBottomSheet>
    </MapLayout>
  );
}
