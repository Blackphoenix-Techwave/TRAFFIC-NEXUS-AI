import { useState } from "react";
import type { MapRef } from "react-map-gl/maplibre";
import type { CreateTripResult, Policy, Trip } from "@/api/app";
import {
  IncidentPins,
  MapPanel,
  NavArrow,
  NavigationOverlay,
  RouteOptionsPanel,
  TripRouteLayers,
  tripRoutes,
  useIncidents,
  useNavigation,
  type Navigation,
} from "@/map";
import { NAV_TEXT } from "@/map/strings";
import { Button } from "@/ui/primitives/button";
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
import type { TripRequestResult } from "./trip-types";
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
  /** รับทริปใหม่เมื่อหลุดเส้นระหว่างนำทาง (เช่น useTripResult().start) ไม่ส่ง = ไม่ขอเส้นใหม่อัตโนมัติ */
  onTripRequested?: (result: TripRequestResult) => void;
}

type ReadyTrip = { trip: Trip; policy: Policy | null };
type SharedSelection = RouteSelection & { onSelect: (id: string) => void };
const toRequest = (r: CreateTripResult): TripRequestResult =>
  "jobId" in r ? { kind: "job", jobId: r.jobId } : { kind: "trip", tripId: r.trip.id };

/** การ์ดเส้นทางของทริปในแผงล่าง/แผงข้าง เลือกแล้วเส้นบนแผนที่เปลี่ยนตาม */
function TripCards({
  ready,
  selection,
  nav,
}: {
  ready: ReadyTrip;
  selection: SharedSelection;
  nav: Navigation;
}) {
  const { candidates, assignedId, distributed } = tripRoutes(ready.trip, ready.policy);
  const label = statusLabelOf(ready.trip.labels);
  const asOf = ready.policy?.createdAt ?? ready.trip.createdAt;
  return (
    <div className="flex flex-col gap-3">
      {/* FE5: นำทางตามเส้นที่ระบบจัด ขอตำแหน่งเมื่อกดเท่านั้น HUD ลอยบนแผนที่ (overlay ของ MapPanel) */}
      {!nav.active ? (
        <Button type="button" className="w-fit" onClick={nav.start}>
          {NAV_TEXT.start}
        </Button>
      ) : null}
      <RouteOptionsPanel
        candidates={candidates}
        assignedId={assignedId}
        selectedId={selection.selectedId ?? assignedId}
        distributed={distributed}
        statusLabel={label}
        asOf={asOf}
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
  nav,
}: {
  ready: ReadyTrip | null;
  selection: SharedSelection;
  incidents: ReturnType<typeof useIncidents>;
  nav: Navigation;
}) {
  return (
    <div className="flex flex-col gap-3">
      <IncidentNotice {...incidents} />
      {ready ? (
        <TripCards ready={ready} selection={selection} nav={nav} />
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

export function UserScreen({ desktop, view, onViewChange, result, selection, onTripRequested }: Props) {
  const switcher = <ViewSwitch view={view} onChange={onViewChange} />;
  const incidents = useIncidents();
  const [incidentId, setIncidentId] = useState<string | undefined>();
  const ready = result.status === "ready" ? { trip: result.trip, policy: result.policy } : null;
  const [map, setMap] = useState<MapRef | null>(null);
  const nav = useNavigation({
    map,
    trip: ready?.trip ?? null,
    policy: ready?.policy ?? null,
    onRerouted: onTripRequested ? (r) => onTripRequested(toRequest(r)) : undefined,
  });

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
      {nav.active && nav.position ? <NavArrow at={nav.position} heading={nav.heading} /> : null}
      <IncidentPins
        incidents={incidents.incidents}
        selectedId={incidentId}
        onSelect={(id) => setIncidentId((cur) => (cur === id ? undefined : id))}
      />
    </>
  );
  const body = <SheetBody ready={ready} selection={selection} incidents={incidents} nav={nav} />;
  const overlay = ready ? (
    <NavigationOverlay
      nav={nav}
      statusLabel={statusLabelOf(ready.trip.labels)}
      asOf={ready.policy?.createdAt ?? ready.trip.createdAt}
    />
  ) : null;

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
        <MapPanel className="h-full" onHandle={setMap} overlay={overlay}>
          {layers}
        </MapPanel>
      </DesktopLayout>
    );
  }
  return (
    <MapLayout
      header={<Header pathname="/" linkComponent={NavLink} />}
      // ระหว่างนำทางซ่อนปุ่มสลับหน้า ให้แผนที่สูงขึ้น
      search={nav.active ? undefined : switcher}
      tabBar={<TabBar pathname="/" linkComponent={NavLink} />}
    >
      {/* FE8: แผงอยู่ในกรอบแผนที่ ไม่ทับแถบ attribution ข้อจำกัดของข้อมูล และ TabBar */}
      <MapPanel
        className="h-full"
        onHandle={setMap}
        overlay={overlay}
        // จอมือถือ: ปุ่มควบคุมแผนที่บังลูกศรของผู้ใช้ระหว่างนำทาง
        hideControls={nav.active}
        // ระหว่างนำทางซ่อนแผงล่าง ให้เห็นแผนที่เต็มกรอบ (HUD อยู่บนแผนที่) จบการนำทางแล้วแผงกลับมา
        sheet={nav.active ? undefined : (container) => (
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
