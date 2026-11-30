import { useRef } from "react";
import ReactMap, {
  Marker,
  type MapProps as ReactMapProps,
  type MapRef,
} from "react-map-gl/maplibre";
import type { Camera, Incident, IncidentKind, StatusLabel } from "@/api/types";
import { DataStatusBadge } from "@/ui/components/data-status-badge";
import { UiErrorBoundary } from "@/ui/components/ui-error-boundary";
import { UI_ERROR_CODES } from "@/ui/lib/errors";
import { UI_STRINGS } from "@/ui/strings.th";
import { MapControls, type MapPanDirection } from "./map-controls";
import { CameraPin, IncidentPin, type IncidentPinKind } from "./map-pins";
import { RoadLayer, type RoadCollection } from "./road-layer";

const M = UI_STRINGS.map;
const PAN_STEP_PX = 100;

const PIN_KIND: Record<IncidentKind, IncidentPinKind> = {
  accident: "accident",
  breakdown: "jam",
  roadwork: "construction",
  flood: "flood",
  closure: "construction",
  other: "jam",
};

const PAN_DELTA: Record<MapPanDirection, [number, number]> = {
  up: [0, -PAN_STEP_PX],
  down: [0, PAN_STEP_PX],
  left: [-PAN_STEP_PX, 0],
  right: [PAN_STEP_PX, 0],
};

function incidentKindText(kind: string): string {
  return (M.kinds as Record<string, string>)[kind] ?? M.kinds.other;
}

export interface MapProps {
  mapStyle: ReactMapProps["mapStyle"];
  initialViewState: { longitude: number; latitude: number; zoom: number };
  incidents?: Incident[];
  cameras?: Camera[];
  roads?: RoadCollection;
  /** ตำแหน่งของผู้ใช้ ใช้วาดจุดเท่านั้น: ไม่เก็บใน ref หรือ state และไม่ส่งต่อที่ใด */
  me?: { lat: number; lng: number };
  selectedIncidentId?: string;
  selectedCameraId?: string;
  onSelectIncident?: (incidentId: string) => void;
  onSelectCamera?: (cameraId: string) => void;
  /** ผู้ใช้กด ◎: ผู้เรียกเป็นคนตัดสินใจว่าจะทำอย่างไรกับตำแหน่ง */
  onLocate?: () => void;
  /** ป้ายสถานะข้อมูลของชั้นข้อมูลจราจร (NFR6.5): Map เป็นเจ้าของป้าย แสดงในแผงควบคุมแผนที่ */
  statusLabel: StatusLabel;
  asOf: string;
}

function MapInner({
  mapStyle,
  initialViewState,
  incidents = [],
  cameras = [],
  roads,
  me,
  selectedIncidentId,
  selectedCameraId,
  onSelectIncident,
  onSelectCamera,
  onLocate,
  statusLabel,
  asOf,
}: MapProps) {
  const ref = useRef<MapRef>(null);
  return (
    <div role="region" aria-label={M.region} className="relative size-full min-h-64">
      <ReactMap
        ref={ref}
        mapStyle={mapStyle}
        initialViewState={initialViewState}
        attributionControl={false}
        style={{ width: "100%", height: "100%" }}
      >
        {roads ? <RoadLayer roads={roads} /> : null}
        {incidents.map((incident) => {
          const pending = incident.status === "suspected";
          const status = pending ? `◆ ${M.pending}` : `● ${M.verified}`;
          return (
            <Marker
              key={incident.incident_id}
              longitude={incident.location.lng}
              latitude={incident.location.lat}
              anchor="center"
            >
              <IncidentPin
                kind={PIN_KIND[incident.kind as IncidentKind] ?? "jam"}
                pending={pending}
                selected={incident.incident_id === selectedIncidentId}
                label={`${incidentKindText(incident.kind)} ${incident.description} ${status}`
                  .replace(/\s+/g, " ")
                  .trim()}
                onClick={() => onSelectIncident?.(incident.incident_id)}
              />
            </Marker>
          );
        })}
        {cameras.map((camera) => (
          <Marker
            key={camera.camera_id}
            longitude={camera.location.lng}
            latitude={camera.location.lat}
            anchor="center"
          >
            <CameraPin
              offline={camera.freshness === "stale"}
              selected={camera.camera_id === selectedCameraId}
              label={`${UI_STRINGS.rows.camera} ${camera.name}`}
              onClick={() => onSelectCamera?.(camera.camera_id)}
            />
          </Marker>
        ))}
        {me ? (
          <Marker longitude={me.lng} latitude={me.lat} anchor="center">
            <span
              role="img"
              aria-label={M.me}
              data-testid="map-me"
              className="block size-4 rounded-full border-2 border-card bg-primary shadow-md"
            />
          </Marker>
        ) : null}
      </ReactMap>
      <div className="absolute bottom-3 left-3 max-w-[calc(100%-6rem)]">
        <DataStatusBadge kind={statusLabel} asOf={asOf} size="sm" badgeScope="owner" />
      </div>
      <div className="absolute right-3 bottom-3">
        <MapControls
          onZoom={(d) => (d === 1 ? ref.current?.zoomIn() : ref.current?.zoomOut())}
          onPan={(dir) => ref.current?.panBy(PAN_DELTA[dir])}
          onLocate={() => onLocate?.()}
        />
      </div>
    </div>
  );
}

/** แผนที่ของ DS: ห่อ UiErrorBoundary (E-UI-MAP-01) เพื่อไม่ให้ความล้มเหลวของ WebGL ทำให้ทั้งหน้าล้ม */
export function Map(props: MapProps) {
  return (
    <UiErrorBoundary component="Map" code={UI_ERROR_CODES.map}>
      <MapInner {...props} />
    </UiErrorBoundary>
  );
}
