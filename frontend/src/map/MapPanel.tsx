import "maplibre-gl/dist/maplibre-gl.css";

import maplibregl from "maplibre-gl";
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import ReactMap, { Marker, type MapRef } from "react-map-gl/maplibre";

import { useAttribution } from "@/hooks/useAttribution";
import { AttributionBar, MapControls, UiErrorBoundary, type MapPanDirection } from "@/ui";
import { UI_ERROR_CODES } from "@/ui/lib/errors";
import { cn } from "@/ui/lib/utils";
import { Button } from "@/ui/primitives/button";
import { UI_STRINGS } from "@/ui/strings.th";

import { attributionEntries } from "./attribution";
import { MapLimits } from "./MapLimits";
import { createMapHostFilter, registerBlockedProtocol } from "./host-filter";
import { MAP_TEXT } from "./strings";
import { useBasemap } from "./useBasemap";
import { useIsDesktop } from "./useIsDesktop";
import { useMyLocation } from "./useMyLocation";

export interface MapPanelProps {
  className?: string;
  /** ชั้นของผู้เรียก: `<Source>`, `<Layer>`, `<Marker>` จาก react-map-gl/maplibre */
  children?: ReactNode;
  /**
   * ได้ MapRef เมื่อแผนที่พร้อม และ null เมื่อแผนที่ถูกถอด ใช้ fit และรับการคลิกของผู้เรียก
   * เรียกเฉพาะตอนแผนที่เปลี่ยน การเปลี่ยนตัวฟังก์ชันไม่ทำให้เรียกซ้ำ จึงต้องส่งตั้งแต่ render แรก
   */
  onHandle?: (map: MapRef | null) => void;
  /**
   * แผงที่ต้องอยู่ในกรอบแผนที่เท่านั้น (เช่น `MapBottomSheet`) ได้ element ของกรอบเมื่อพร้อม
   * แผงในกรอบนี้ไม่ทับแถบ attribution ข้อจำกัดของข้อมูล และเมนูล่างที่อยู่นอกกรอบ
   */
  sheet?: (container: HTMLElement) => ReactNode;
  /** แผงที่ลอยบนขอบบนของแผนที่ เช่น HUD นำทาง (FE5) อยู่เหนือข้อความสถานะของแผนที่ */
  overlay?: ReactNode;
  /**
   * ซ่อนปุ่มซูมและเลื่อนแผนที่ ใช้ระหว่างนำทางบนจอเล็กที่ปุ่มบังลูกศรของผู้ใช้ (กล้องตามผู้ใช้อยู่แล้ว
   * และ HUD มีปุ่มกลับมาตาม) ไม่ส่ง = แสดงตามปกติ
   */
  hideControls?: boolean;
}

/** มุมมองเริ่มต้น: กลางกรุงเทพฯ */
const DEFAULT_VIEW = { longitude: 100.5347, latitude: 13.7563, zoom: 12 };
const LOCATE_ZOOM = 15;
const MAX_PITCH = 70;
const PAN_STEP_PX = 100;
const PAN_DELTA: Record<MapPanDirection, [number, number]> = {
  up: [0, -PAN_STEP_PX],
  down: [0, PAN_STEP_PX],
  left: [-PAN_STEP_PX, 0],
  right: [PAN_STEP_PX, 0],
};
const NOTICE = "rounded-lg border border-border bg-card px-3 py-2 text-body-sm shadow-sm";

registerBlockedProtocol(maplibregl);

/**
 * แผนที่พื้นหลังพร้อมปุ่มควบคุมและ attribution สร้างแผนที่ครั้งเดียว สลับพื้นหลังด้วยการเปลี่ยน style
 * ความสูงมาจากผู้เรียก (`className`) ตัวแผงยืดเต็มความกว้าง
 */
export function MapPanel({ className, children, onHandle, sheet, overlay, hideControls = false }: MapPanelProps) {
  const [region, setRegion] = useState<HTMLDivElement | null>(null);
  const basemap = useBasemap();
  const catalogue = useAttribution();
  const { me, status, locate } = useMyLocation();
  const desktop = useIsDesktop();
  const [transformRequest] = useState(() => createMapHostFilter());

  const handle = useRef<MapRef | null>(null);
  const listener = useRef(onHandle);
  useLayoutEffect(() => {
    listener.current = onHandle;
  });
  // ref ต้องคงตัว ไม่เช่นนั้น onHandle ที่สร้างใหม่ทุก render จะถูกเรียก null สลับกับแผนที่ไม่หยุด
  const setHandle = useCallback((next: MapRef | null) => {
    if (handle.current === next) return;
    handle.current = next;
    listener.current?.(next);
  }, []);

  const goToMe = async () => {
    const point = await locate();
    const map = handle.current;
    if (!point || !map) return;
    map.easeTo({ center: [point.lng, point.lat], zoom: Math.max(map.getZoom(), LOCATE_ZOOM) });
  };

  const basemapNotice = MAP_TEXT.basemap[basemap.state];
  const canRetry = basemap.state === "fallback" || basemap.state === "blank";

  return (
    <div
      data-testid="map-panel"
      data-basemap={basemap.state}
      className={cn("flex min-h-0 w-full flex-col", className)}
    >
      <div
        ref={setRegion}
        role="region"
        aria-label={UI_STRINGS.map.region}
        // overflow-clip ไม่ใช่ overflow-hidden: โฟกัสปุ่มในแผงล่างต้องไม่เลื่อนกรอบแผนที่ (hidden ยังเลื่อนด้วยโค้ดได้)
        className="relative min-h-40 flex-1 overflow-clip"
      >
        {/* ล้อม children ด้วย: ชั้นของผู้เรียกที่พังต้องไม่ทำให้ attribution และทั้งหน้าหายไป */}
        <div className="absolute inset-0 bg-map-land">
          <UiErrorBoundary component="MapPanel" code={UI_ERROR_CODES.map}>
            <ReactMap
              ref={setHandle}
              mapLib={maplibregl}
              mapStyle={basemap.mapStyle}
              // เปลี่ยน style ทั้งชุด: style เดิมถูกตัดเหตุการณ์และยกเลิกคำขอ จึงไม่ปนกับของแหล่งใหม่
              styleDiffing={false}
              initialViewState={DEFAULT_VIEW}
              // ค่าเริ่มต้นของ MapLibre จำกัดที่ 60 องศา โหมดนำทาง 3D ใช้ 62 (FE5)
              maxPitch={MAX_PITCH}
              attributionControl={false}
              transformRequest={transformRequest}
              style={{ width: "100%", height: "100%" }}
              onLoad={(event) => basemap.onProgress(event.target)}
              onIdle={(event) => basemap.onProgress(event.target)}
              onRender={(event) => basemap.onProgress(event.target)}
              onStyleData={(event) => basemap.onStyleData(event.target)}
              onError={basemap.onError}
              onData={basemap.onData}
            >
              {children}
              {me ? (
                <Marker longitude={me.lng} latitude={me.lat} anchor="center">
                  <span
                    role="img"
                    aria-label={UI_STRINGS.map.me}
                    data-testid="map-me"
                    className="block size-4 rounded-full border-2 border-card bg-primary shadow-md"
                  />
                </Marker>
              ) : null}
            </ReactMap>
          </UiErrorBoundary>
        </div>
        {/* ข้อความอยู่มุมบนซ้าย ปุ่มควบคุมอยู่มุมล่างขวา */}
        <div className="pointer-events-none absolute top-3 right-3 left-3 flex flex-col items-start gap-2">
          {overlay ? (
            <div data-testid="map-overlay" className="pointer-events-auto w-full max-w-md">
              {overlay}
            </div>
          ) : null}
          {/* ข้อความพื้นหลังอยู่ท้ายสุด ปุ่มลองใหม่จึงติดกับข้อความที่มันแก้ */}
          <div role="status" className="flex max-w-md flex-col items-start gap-2">
            {status ? <p className={NOTICE}>{MAP_TEXT.location[status]}</p> : null}
            {basemapNotice ? <p className={NOTICE}>{basemapNotice}</p> : null}
          </div>
          {canRetry ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="pointer-events-auto shadow-sm"
              onClick={basemap.retry}
            >
              {MAP_TEXT.retry}
            </Button>
          ) : null}
        </div>
        <div className="absolute right-3 bottom-3" hidden={hideControls}>
          <MapControls
            compact={!desktop}
            onZoom={(d) => (d === 1 ? handle.current?.zoomIn() : handle.current?.zoomOut())}
            onPan={(dir) => handle.current?.panBy(PAN_DELTA[dir])}
            onLocate={() => void goToMe()}
          />
        </div>
        {sheet && region ? sheet(region) : null}
      </div>
      <AttributionBar entries={attributionEntries(catalogue)} tilesText={basemap.tilesText} />
      <MapLimits />
    </div>
  );
}
