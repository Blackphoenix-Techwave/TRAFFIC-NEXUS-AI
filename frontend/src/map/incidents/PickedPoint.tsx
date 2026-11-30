import { MapPin } from "lucide-react";
import { Marker } from "react-map-gl/maplibre";
import { INCIDENT_TEXT } from "../strings";
import type { LonLat } from "../routes/types";
/** หมุดจุดที่เลือกแจ้งเหตุ ไม่แสดงพิกัดเป็นตัวเลขและไม่ log */
export function PickedPoint({ point }: { point: LonLat | null }) {
  if (!point) return null;
  return (
    <Marker longitude={point[0]} latitude={point[1]} anchor="bottom">
      <span
        role="img"
        aria-label={INCIDENT_TEXT.pickedLabel}
        className="pointer-events-none flex text-primary drop-shadow-md"
      >
        <MapPin aria-hidden="true" className="size-9 fill-card" strokeWidth={2.5} />
      </span>
    </Marker>
  );
}
