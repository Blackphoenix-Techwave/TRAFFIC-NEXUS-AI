import { Navigation2 } from "lucide-react";
import { Marker } from "react-map-gl/maplibre";
import { NAV_TEXT } from "../strings";
import type { LonLat } from "../routes/types";
/** หมุดลูกศรของผู้ใช้ หมุนตามทิศและแนบกับพื้นแผนที่ (หมุนและเอียงไปกับแผนที่ใน 3D) */
export function NavArrow({ at, heading }: { at: LonLat; heading: number | null }) {
  return (
    <Marker
      longitude={at[0]}
      latitude={at[1]}
      anchor="center"
      rotation={heading ?? 0}
      rotationAlignment="map"
      pitchAlignment="map"
    >
      <span role="img" aria-label={NAV_TEXT.arrow} data-testid="nav-arrow" data-heading={heading ?? ""} className="pointer-events-none flex">
        <Navigation2 aria-hidden="true" className="size-9 fill-primary stroke-card text-primary drop-shadow-md" strokeWidth={1.5} />
      </span>
    </Marker>
  );
}
