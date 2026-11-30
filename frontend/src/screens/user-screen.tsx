import { MapPanel } from "@/map";
import { MapBottomSheet } from "@/ui/components/map-bottom-sheet";
import { Header } from "@/ui/layout/header";
import { DesktopLayout, MapLayout } from "@/ui/layout/layouts";
import { SidePanel } from "@/ui/layout/side-panel";
import { TabBar } from "@/ui/layout/tab-bar";
import { TopBar } from "@/ui/layout/top-bar";
import { NavLink } from "./nav-link";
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
        topBar={<TopBar pathname="/" linkComponent={NavLink} />}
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
      header={<Header pathname="/" linkComponent={NavLink} />}
      search={switcher}
      tabBar={<TabBar pathname="/" linkComponent={NavLink} />}
    >
      {/* แผงอยู่ในกรอบแผนที่ ไม่ทับแถบ attribution ข้อจำกัดของข้อมูล และ TabBar */}
      <MapPanel
        className="h-full"
        sheet={(container) => (
          <MapBottomSheet title={S.sheetTitle} container={container}>
            <p className="px-4 text-body-sm text-muted-foreground">{S.sheetEmpty}</p>
          </MapBottomSheet>
        )}
      />
    </MapLayout>
  );
}
