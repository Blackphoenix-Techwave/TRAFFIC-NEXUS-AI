// __TN_FIXTURE__ แผนที่ปลอมแทน react-map-gl/maplibre
// ใช้: vi.mock("react-map-gl/maplibre", async () => (await import("./fake-map")).rglModule());
// เลียนแบบรุ่นจริง: ref ได้แผนที่หลัง mount หนึ่งจังหวะ และ style ใหม่ถูกติดตั้งช้ากว่าพร็อพ (สั่งเอง)
import { act } from "@testing-library/react";
import * as React from "react";
import { vi } from "vitest";

import type { StyleProbe } from "../styles";
import { PRIMARY_STYLE } from "../styles";

/** style ของแหล่งหลักแบบย่อ: โฮสต์จริง ชั้นป้ายชื่อ ป้ายเลขทางหลวง และชั้นของผู้เรียก */
export function primaryStyle(): StyleProbe {
  return {
    sources: {
      ne2_shaded: {
        type: "raster",
        tiles: ["https://tiles.openfreemap.org/natural_earth/{z}/{x}/{y}.png"],
      },
      openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
      caller: { type: "geojson", data: {} },
    },
    layers: [
      { id: "water", type: "fill", source: "openmaptiles" },
      {
        id: "place",
        type: "symbol",
        source: "openmaptiles",
        layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]] },
      },
      { id: "road-name", type: "symbol", source: "openmaptiles", layout: { "text-field": "{name}" } },
      {
        id: "shield",
        type: "symbol",
        source: "openmaptiles",
        layout: { "text-field": ["to-string", ["get", "ref"]] },
      },
      {
        id: "caller-label",
        type: "symbol",
        source: "caller",
        layout: { "text-field": ["get", "name"] },
      },
    ],
  };
}

export const resolveStyle = (mapStyle: unknown): StyleProbe =>
  mapStyle === PRIMARY_STYLE ? primaryStyle() : (mapStyle as StyleProbe);

type Props = Record<string, unknown> & { children?: React.ReactNode };
type Handler = (event: unknown) => void;

function createMap(props: Props) {
  const map = {
    props,
    installed: undefined as StyleProbe | undefined,
    loaded: false,
    zoom: 12,
    isStyleLoaded: () => map.loaded,
    getStyle: () => map.installed,
    setLayoutProperty: vi.fn(),
    getZoom: () => map.zoom,
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    panBy: vi.fn(),
    easeTo: vi.fn(),
    /** เหตุการณ์ผ่าน map.on/off (เช่น touchstart, contextmenu) แยกจาก props ของ ReactMap */
    listeners: new Map<string, Set<Handler>>(),
    center: { lng: 100.5, lat: 13.75 },
    getCenter: () => map.center,
    on(name: string, fn: Handler) {
      if (!map.listeners.has(name)) map.listeners.set(name, new Set());
      map.listeners.get(name)?.add(fn);
    },
    off(name: string, fn: Handler) {
      map.listeners.get(name)?.delete(fn);
    },
    fire(name: string, e: unknown = {}) {
      act(() => map.listeners.get(name)?.forEach((fn) => fn(e)));
    },
    emit(name: string, extra: Record<string, unknown> = {}) {
      act(() => (map.props[name] as Handler | undefined)?.({ target: map, ...extra }));
    },
    /** ติดตั้ง style ตามพร็อพปัจจุบัน ยังโหลดไม่เสร็จ แล้วยิง styledata */
    install() {
      map.installed = resolveStyle(map.props.mapStyle);
      map.loaded = false;
      map.emit("onStyleData");
    },
    /** ติดตั้งและโหลดครบ แล้วยิง idle */
    finish() {
      map.install();
      map.loaded = true;
      map.emit("onIdle");
    },
  };
  return map;
}

export type FakeMap = ReturnType<typeof createMap>;

/** แผนที่ทุกตัวที่เคยถูกสร้าง */
export const fakeMaps: FakeMap[] = [];

export function theMap(): FakeMap {
  const map = fakeMaps.at(-1);
  if (!map) throw new Error("ยังไม่มีแผนที่ถูกสร้าง");
  return map;
}

export function rglModule() {
  const h = React.createElement;
  const ReactMap = React.forwardRef<unknown, Props>(function ReactMap(props, ref) {
    const [map] = React.useState(() => createMap(props));
    map.props = props;
    const [ready, setReady] = React.useState(false);
    React.useEffect(() => {
      if (!fakeMaps.includes(map)) fakeMaps.push(map);
      setReady(true);
    }, [map]);
    React.useImperativeHandle(ref, () => (ready ? map : null), [ready, map]);
    return h("div", { "data-testid": "rgl-map" }, props.children as React.ReactNode);
  });
  const passthrough = (testId: string) =>
    function Passthrough({ children, id }: Props) {
      return h("div", { "data-testid": id ? `${testId}-${String(id)}` : testId }, children);
    };
  return {
    default: ReactMap,
    Marker: passthrough("rgl-marker"),
    Popup: passthrough("rgl-popup"),
    Source: passthrough("source"),
    Layer: passthrough("layer"),
  };
}
