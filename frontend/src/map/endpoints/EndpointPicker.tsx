import { MapPin } from "lucide-react";
import { useState } from "react";
import { Marker, type MapRef } from "react-map-gl/maplibre";
import { ModeSegment } from "@/ui/components/selectors";
import { ErrorText } from "@/ui/components/display-parts";
import { Button } from "@/ui/primitives/button";
import { CenterMark } from "../incidents/CenterMark";
import { pickAt, pickCenter, usePickPoint } from "../incidents/pick-point";
import { MapPanel } from "../MapPanel";
import type { LonLat } from "../routes/types";
import { ENDPOINT_TEXT, INCIDENT_TEXT } from "../strings";

export type EndpointKey = "from" | "to";

export interface EndpointPickerProps {
  from: LonLat | null;
  to: LonLat | null;
  /** ได้จุดในพื้นที่บริการของต้นทางหรือปลายทาง พิกัดอยู่ในหน่วยความจำเท่านั้น ห้าม log */
  onPick: (key: EndpointKey, point: LonLat) => void;
  /** จุดที่จะปักก่อน (ค่าเริ่มต้น: ต้นทาง ถ้ามีแล้วเป็นปลายทาง) */
  initialTarget?: EndpointKey;
  className?: string;
}

function EndpointMarker({ point, kind }: { point: LonLat | null; kind: EndpointKey }) {
  if (!point) return null;
  const color = kind === "from" ? "text-primary" : "text-destructive";
  return (
    <Marker longitude={point[0]} latitude={point[1]} anchor="bottom">
      <span
        role="img"
        aria-label={ENDPOINT_TEXT.markerLabel[kind]}
        data-testid={`endpoint-${kind}`}
        className={`pointer-events-none flex flex-col items-center drop-shadow-md ${color}`}
      >
        <span className="rounded bg-card px-1 text-caption font-semibold">{ENDPOINT_TEXT.target[kind]}</span>
        <MapPin aria-hidden="true" className="size-9 fill-card" strokeWidth={2.5} />
      </span>
    </Marker>
  );
}

/**
 * ปักหมุดต้นทางและปลายทางบนแผนที่ แบบเดียวกับการเลือกจุดแจ้งเหตุ (FE4):
 * กดค้าง (มือถือ) คลิกขวา (คอมพิวเตอร์) หรือปุ่ม "ใช้จุดกลางแผนที่" (WCAG 2.5.7)
 * เลือกว่ากำลังปักจุดไหนด้วยตัวเลือกด้านบน ปักต้นทางแล้วเลื่อนไปปลายทางเองถ้ายังไม่มี
 */
export function EndpointPicker({ from, to, onPick, initialTarget, className }: EndpointPickerProps) {
  const [map, setMap] = useState<MapRef | null>(null);
  const [target, setTarget] = useState<EndpointKey>(initialTarget ?? (from && !to ? "to" : "from"));
  const [outOfArea, setOutOfArea] = useState(false);

  const handlers = {
    onPick: (p: LonLat) => {
      setOutOfArea(false);
      onPick(target, p);
      if (target === "from" && !to) setTarget("to");
    },
    onOutOfArea: () => setOutOfArea(true),
  };
  usePickPoint(map, handlers);

  return (
    <section aria-label={ENDPOINT_TEXT.mapLabel} className={`flex flex-col gap-2 ${className ?? ""}`}>
      <ModeSegment
        label={ENDPOINT_TEXT.targetLabel}
        value={target}
        onChange={(v) => setTarget(v as EndpointKey)}
        items={[
          { value: "from", label: ENDPOINT_TEXT.target.from },
          { value: "to", label: ENDPOINT_TEXT.target.to },
        ]}
      />
      <p className="text-caption text-subtle-foreground">{ENDPOINT_TEXT.hint[target]}</p>
      {/* ปุ่มตำแหน่งของฉันบนแผนที่ = ปักจุดที่กำลังเลือกไว้ที่ตำแหน่งปัจจุบัน */}
      <MapPanel
        className="min-h-[28rem] overflow-hidden rounded-lg border"
        onHandle={setMap}
        onLocated={(p) => pickAt(p, handlers)}
      >
        <EndpointMarker point={from} kind="from" />
        <EndpointMarker point={to} kind="to" />
        <CenterMark />
      </MapPanel>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-fit"
        disabled={!map}
        onClick={() => pickCenter(map, handlers)}
      >
        {INCIDENT_TEXT.useCenter}
      </Button>
      {outOfArea ? <ErrorText>{INCIDENT_TEXT.outOfArea}</ErrorText> : null}
    </section>
  );
}
