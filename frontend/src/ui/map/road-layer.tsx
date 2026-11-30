import { useEffect, useState } from "react";
import { Layer, Source } from "react-map-gl/maplibre";

export type RoadLevel = "free" | "heavy" | "jam";

/** GeoJSON ของเส้นถนนที่ผู้เรียกส่งมา: ทุกเส้นมี properties.level เป็นหนึ่งใน 3 ระดับของ DS */
export interface RoadCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: { type: "LineString"; coordinates: number[][] };
    properties: { level: RoadLevel; id?: string };
  }>;
}

export interface RoadColors {
  free: string;
  heavy: string;
  jam: string;
  casing: string;
}

// paint expression ของ MapLibre อ่าน CSS variable ไม่ได้ จึงอ่านค่าจริงจาก token --tn-* (W9 ข้อ 3)
export function readRoadColors(root: Element = document.documentElement): RoadColors {
  const style = getComputedStyle(root);
  const read = (name: string) => style.getPropertyValue(name).trim();
  return {
    free: read("--tn-free"),
    heavy: read("--tn-heavy"),
    jam: read("--tn-jam"),
    casing: read("--tn-map-casing"),
  };
}

/** อ่านสีถนนจาก token และอ่านใหม่เมื่อธีมเปลี่ยน (class ของ <html>) */
export function useRoadColors(): RoadColors {
  const [colors, setColors] = useState<RoadColors>(() => readRoadColors());
  useEffect(() => {
    const observer = new MutationObserver(() => setColors(readRoadColors()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return colors;
}

// ความกว้างตาม DS: free 6, heavy 7 (เส้นประ [2,1]), jam 10 และ casing กว้างกว่า 2px
const WIDTH: Record<RoadLevel, number> = { free: 6, heavy: 7, jam: 10 };

/**
 * ชั้นเส้นถนนของแผนที่ ระดับสื่อด้วยความกว้างและลายเส้น ไม่ใช้สีอย่างเดียว (NFR8)
 * เป็นส่วนประกอบของ Map: ไม่มีป้ายสถานะข้อมูลของตัวเอง
 */
export function RoadLayer({ roads, colors }: { roads: RoadCollection; colors?: RoadColors }) {
  const live = useRoadColors();
  const c = colors ?? live;
  return (
    <Source id="tn-roads" type="geojson" data={roads}>
      <Layer
        id="tn-roads-casing"
        type="line"
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{
          "line-color": c.casing,
          "line-width": [
            "match",
            ["get", "level"],
            "jam",
            WIDTH.jam + 2,
            "heavy",
            WIDTH.heavy + 2,
            WIDTH.free + 2,
          ],
        }}
      />
      <Layer
        id="tn-roads-free"
        type="line"
        filter={["==", ["get", "level"], "free"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": c.free, "line-width": WIDTH.free }}
      />
      <Layer
        id="tn-roads-heavy"
        type="line"
        filter={["==", ["get", "level"], "heavy"]}
        layout={{ "line-join": "round" }}
        paint={{ "line-color": c.heavy, "line-width": WIDTH.heavy, "line-dasharray": [2, 1] }}
      />
      <Layer
        id="tn-roads-jam"
        type="line"
        filter={["==", ["get", "level"], "jam"]}
        layout={{ "line-cap": "round", "line-join": "round" }}
        paint={{ "line-color": c.jam, "line-width": WIDTH.jam }}
      />
    </Source>
  );
}
