import { useEffect, useState } from "react";
import { Marker } from "react-map-gl/maplibre";
import { IncidentPin } from "@/ui";
import { cn } from "@/ui/lib/utils";
import { INCIDENT_TEXT } from "../strings";
import { ageLong, ageMinutes, ageShort } from "./age";
import type { MapIncident } from "./types";
export interface IncidentPinsProps {
  incidents: MapIncident[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  /** เวลาปัจจุบัน (ms) ใช้ในเทสต์ ไม่ส่ง = ใช้เวลาจริงและอัปเดตทุกนาที */
  now?: number;
}
function useNow(fixed?: number): number {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (fixed !== undefined) return;
    const id = window.setInterval(() => setTick(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, [fixed]);
  return fixed ?? tick;
}
export function pinLabel(i: MapIncident, now: number): string {
  const S = INCIDENT_TEXT;
  const status = i.confirmed ? S.confirmed : S.pending;
  const near = i.roadName ? `${S.nearPrefix} ${i.roadName}` : "";
  return [i.kindTh, i.title, near, `${S.source[i.source]} ${status}`, ageLong(ageMinutes(i.observedAt, now))]
    .filter(Boolean)
    .join(" · ");
}
/**
 * หมุดเหตุ iTIC และผู้ใช้ ใส่เป็น children ของ `MapPanel`
 * แยกที่มาด้วยป้ายข้อความใต้หมุด (iTIC / ผู้ใช้) ไม่ใช้สีอย่างเดียว ป้ายบอกอายุด้วย
 */
export function IncidentPins({ incidents, selectedId, onSelect, now }: IncidentPinsProps) {
  const t = useNow(now);
  return (
    <>
      {incidents.map((i) => (
        <Marker key={i.id} longitude={i.at[0]} latitude={i.at[1]} anchor="center">
          <div className="flex flex-col items-center gap-0.5" data-incident={i.id}>
            <IncidentPin
              kind={i.kind}
              pending={!i.confirmed}
              selected={i.id === selectedId}
              label={pinLabel(i, t)}
              onClick={() => onSelect?.(i.id)}
            />
            <span
              aria-hidden="true"
              className={cn(
                "rounded-full border bg-card px-1.5 font-mono text-micro font-semibold tabular shadow-sm",
                i.source === "itic" ? "border-primary text-primary" : "border-sim text-sim",
              )}
            >
              {INCIDENT_TEXT.source[i.source]} · {ageShort(ageMinutes(i.observedAt, t))}
            </span>
          </div>
        </Marker>
      ))}
    </>
  );
}
