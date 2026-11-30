import { Layer, Marker, Source } from "react-map-gl/maplibre";
import { cn } from "@/ui/lib/utils";
import { ROUTE_TEXT } from "../strings";
import { shownShare } from "./format";
import { labelPoint } from "./geometry";
import { casingPaint, drawOrder, emphasisOf, linePaint, type RouteEmphasis } from "./route-style";
import type { PolicyCandidate } from "./types";
export interface RouteLayersProps {
  candidates: PolicyCandidate[];
  /** เส้นที่ระบบจัดให้ผู้ใช้ (เด่นสุด) ไม่เปลี่ยนเมื่อผู้ใช้เลือกดูเส้นอื่น */
  assignedId?: string;
  /** เส้นที่ผู้ใช้เลือกดู */
  selectedId?: string;
  /** false = AI ใช้ไม่ได้: ไม่แสดงสัดส่วนบนป้าย */
  distributed: boolean;
  onSelect?: (id: string) => void;
}
export function routeBadgeText(c: PolicyCandidate, distributed: boolean): string {
  const share = distributed ? shownShare(c) : undefined;
  return share === undefined ? c.id : `${c.id} ${share}%`;
}
const BADGE: Record<RouteEmphasis, string> = {
  assigned: "border-primary bg-primary text-primary-foreground",
  selected: "border-foreground bg-card text-foreground",
  other: "border-border bg-card text-subtle-foreground",
};
/**
 * ชั้นเส้นทางผู้สมัครสำหรับใส่เป็น children ของ `MapPanel` (วาดผ่าน Source/Layer/Marker เท่านั้น)
 * เส้นสัดส่วน 0 เป็นเส้นประ ป้ายบอกรหัสและสัดส่วน
 */
export function RouteLayers({
  candidates,
  assignedId,
  selectedId,
  distributed,
  onSelect,
}: RouteLayersProps) {
  const items = candidates
    .map((c) => ({ c, emphasis: emphasisOf(c.id, assignedId, selectedId) }))
    .sort((a, b) => drawOrder(a.emphasis, b.emphasis));
  return (
    <>
      {items.map(({ c, emphasis }) => (
        <Source
          key={c.id}
          id={`route-${c.id}`}
          type="geojson"
          data={{ type: "Feature", properties: { id: c.id }, geometry: c.geometry }}
        >
          <Layer
            id={`route-${c.id}-casing`}
            type="line"
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={casingPaint(emphasis)}
          />
          <Layer
            id={`route-${c.id}-line`}
            type="line"
            layout={{ "line-cap": "round", "line-join": "round" }}
            paint={linePaint(c, emphasis)}
          />
        </Source>
      ))}
      {items.map(({ c, emphasis }) => {
        const at = labelPoint(c.geometry.coordinates);
        if (!at) return null;
        const text = routeBadgeText(c, distributed);
        return (
          <Marker key={c.id} longitude={at[0]} latitude={at[1]} anchor="center">
            <button
              type="button"
              aria-label={`${ROUTE_TEXT.pickPrefix} ${text}`}
              aria-pressed={c.id === selectedId}
              data-route-badge={c.id}
              onClick={() => onSelect?.(c.id)}
              className={cn(
                "min-h-6 rounded-full border px-2 font-mono text-micro font-semibold tabular shadow-sm",
                BADGE[emphasis],
              )}
            >
              {text}
            </button>
          </Marker>
        );
      })}
    </>
  );
}
