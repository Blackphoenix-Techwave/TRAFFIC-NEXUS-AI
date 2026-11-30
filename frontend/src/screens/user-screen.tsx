import { useState } from "react";
import type { Policy, Trip } from "@/api/app";
import { IncidentPins, MapPanel, RouteOptionsPanel, TripRouteLayers, tripRoutes, useIncidents } from "@/map";
import { MapBottomSheet } from "@/ui/components/map-bottom-sheet";
import { Header } from "@/ui/layout/header";
import { DesktopLayout, MapLayout } from "@/ui/layout/layouts";
import { SidePanel } from "@/ui/layout/side-panel";
import { TabBar } from "@/ui/layout/tab-bar";
import { TopBar } from "@/ui/layout/top-bar";
import { AppLink } from "@/ui/lib/app-link";
import { NavLink } from "./nav-link";
import { SCREEN_STRINGS } from "./strings";
import { statusLabelOf, type RouteSelection } from "./trip-result";
import type { TripResultState } from "./use-trip-result";
import { ViewSwitch, type View } from "./view-switch";

const S = SCREEN_STRINGS.user;

interface Props {
  desktop: boolean;
  view: View;
  onViewChange: (v: View) => void;
  /** ทริปเดียวกับหน้า /route (App ถือ state) */
  result: TripResultState;
  /** เส้นที่เลือกดู ใช้ร่วมกันระหว่างการ์ดและเส้นบนแผนที่ */
  selection: SharedSelection;
}

type ReadyTrip = { trip: Trip; policy: Policy | null };
type SharedSelection = RouteSelection & { onSelect: (id: string) => void };

/** การ์ดเส้นทางของทริปในแผงล่าง/แผงข้าง เลือกแล้วเส้นบนแผนที่เปลี่ยนตาม */
function TripCards({ ready, selection }: { ready: ReadyTrip; selection: SharedSelection }) {
  const { candidates, assignedId, distributed } = tripRoutes(ready.trip, ready.policy);
  return (
    <div className="flex flex-col gap-3">
      <RouteOptionsPanel
        candidates={candidates}
        assignedId={assignedId}
        selectedId={selection.selectedId ?? assignedId}
        distributed={distributed}
        statusLabel={statusLabelOf(ready.trip.labels)}
        asOf={ready.policy?.createdAt ?? ready.trip.createdAt}
        onSelect={selection.onSelect}
      />
      <AppLink
        href="/route"
        linkComponent={NavLink}
        className="text-body-sm font-semibold text-primary underline-offset-4 hover:underline"
      >
        {S.detailsLink}
      </AppLink>
    </div>
  );
}

function IncidentNotice({ status, iticStale, iticDown }: ReturnType<typeof useIncidents>) {
  const text =
    status === "error" ? S.incidentsError : iticDown ? S.iticDown : iticStale ? S.iticStale : null;
  return text ? <p className="text-caption text-heavy-ink">{text}</p> : null;
}

function SheetBody({
  ready,
  selection,
  incidents,
}: {
  ready: ReadyTrip | null;
  selection: SharedSelection;
  incidents: ReturnType<typeof useIncidents>;
}) {
  return (
    <div className="flex flex-col gap-3">
      <IncidentNotice {...incidents} />
      {ready ? (
        <TripCards ready={ready} selection={selection} />
      ) : (
        <>
          <p className="text-body-sm text-muted-foreground">{S.sheetEmpty}</p>
          <AppLink
            href="/route"
            linkComponent={NavLink}
            className="text-body-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            {S.requestLink}
          </AppLink>
        </>
      )}
    </div>
  );
}

export function UserScreen({ desktop, view, onViewChange, result, selection }: Props) {
  const switcher = <ViewSwitch view={view} onChange={onViewChange} />;
  const incidents = useIncidents();
  const [incidentId, setIncidentId] = useState<string | undefined>();
  const ready = result.status === "ready" ? { trip: result.trip, policy: result.policy } : null;

  const layers = (
    <>
      {ready ? (
        <TripRouteLayers
          trip={ready.trip}
          policy={ready.policy}
          selectedId={selection.selectedId ?? ready.trip.route.id}
          onSelect={selection.onSelect}
        />
      ) : null}
      <IncidentPins
        incidents={incidents.incidents}
        selectedId={incidentId}
        onSelect={(id) => setIncidentId((cur) => (cur === id ? undefined : id))}
      />
    </>
  );
  const body = <SheetBody ready={ready} selection={selection} incidents={incidents} />;

  if (desktop) {
    return (
      <DesktopLayout
        topBar={<TopBar pathname="/" linkComponent={NavLink} />}
        sidePanel={
          <SidePanel>
            {switcher}
            {body}
          </SidePanel>
        }
      >
        <MapPanel className="h-full">{layers}</MapPanel>
      </DesktopLayout>
    );
  }
  return (
    <MapLayout
      header={<Header pathname="/" linkComponent={NavLink} />}
      search={switcher}
      tabBar={<TabBar pathname="/" linkComponent={NavLink} />}
    >
      {/* FE8: แผงอยู่ในกรอบแผนที่ ไม่ทับแถบ attribution ข้อจำกัดของข้อมูล และ TabBar */}
      <MapPanel
        className="h-full"
        sheet={(container) => (
          <MapBottomSheet title={S.sheetTitle} container={container}>
            {body}
          </MapBottomSheet>
        )}
      >
        {layers}
      </MapPanel>
    </MapLayout>
  );
}
