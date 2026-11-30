// รูปแบบแผนที่: OpenFreeMap liberty เป็นหลัก สำรองเป็นภาพไทล์ OSM และพื้นว่าง
import type { BasemapState } from "./basemap-machine";
import { MAP_TEXT } from "./strings";

export const MAP_PRIMARY_HOST = "tiles.openfreemap.org";
export const MAP_FALLBACK_HOST = "tile.openstreetmap.org";

/** โฮสต์ภายนอกที่แผนที่เรียกได้ มีเฉพาะผู้ให้ไทล์สองรายนี้ */
export const MAP_HOSTS: readonly string[] = [MAP_PRIMARY_HOST, MAP_FALLBACK_HOST];

export const PRIMARY_STYLE = `https://${MAP_PRIMARY_HOST}/styles/liberty`;

export const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {
    osm: {
      type: "raster" as const,
      tiles: [`https://${MAP_FALLBACK_HOST}/{z}/{x}/{y}.png`],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [{ id: "osm", type: "raster" as const, source: "osm" }],
};

/** พื้นว่าง: ไม่มีแหล่งไทล์ เหลือเฉพาะชั้นข้อมูลของผู้เรียก สีพื้นมาจากกรอบของแผนที่ */
export const BLANK_MAP_STYLE = { version: 8 as const, sources: {}, layers: [] };

/** คืนค่าตัวเดิมเสมอสำหรับสถานะเดิม ตัวห่อแผนที่จึงไม่ตั้ง style ซ้ำทุกครั้งที่ render */
export function styleFor(state: BasemapState) {
  if (state === "blank") return BLANK_MAP_STYLE;
  return state === "fallback" ? FALLBACK_STYLE : PRIMARY_STYLE;
}

/** ข้อความ attribution ของรายการ `tiles` ตามแหล่งไทล์ที่ใช้จริง */
export function tilesAttribution(state: BasemapState): string {
  if (state === "blank") return MAP_TEXT.tiles.none;
  return state === "fallback" ? MAP_TEXT.tiles.fallback : MAP_TEXT.tiles.primary;
}

export type BasemapProvider = "primary" | "fallback";

/** รูปของแหล่งข้อมูลและ style เท่าที่ใช้ตรวจว่ามาจากผู้ให้ไทล์รายใด */
export interface SourceProbe {
  type?: string;
  url?: string;
  tiles?: string[];
}

export interface StyleProbe {
  sources?: Record<string, unknown>;
  layers?: ReadonlyArray<object>;
}

/** ผู้ให้ไทล์ที่สถานะนี้ต้องใช้ (พื้นว่างไม่มี) */
export function providerFor(state: BasemapState): BasemapProvider | null {
  if (state === "blank") return null;
  return state === "fallback" ? "fallback" : "primary";
}

/** ผู้ให้ไทล์ของแหล่งข้อมูล ดูจากโฮสต์ ชั้นของผู้เรียก (เช่น GeoJSON) ได้ null */
export function providerOf(source: unknown): BasemapProvider | null {
  const { url, tiles } = (source ?? {}) as SourceProbe;
  const from = (host: string) =>
    [url, ...(tiles ?? [])].some((u) => u?.startsWith(`https://${host}/`));
  if (from(MAP_PRIMARY_HOST)) return "primary";
  return from(MAP_FALLBACK_HOST) ? "fallback" : null;
}

export function providerOfStyle(style: StyleProbe | undefined): BasemapProvider | null {
  for (const source of Object.values(style?.sources ?? {})) {
    const provider = providerOf(source);
    if (provider) return provider;
  }
  return null;
}

/** ป้ายชื่อบนแผนที่: ชื่อไทยก่อน ไม่มีจึงใช้ชื่อหลัก */
export const THAI_NAME: ["coalesce", ["get", string], ["get", string]] = [
  "coalesce",
  ["get", "name:th"],
  ["get", "name"],
];

// อ้างถึง name, name_en, name:latin ฯลฯ ทั้งแบบ expression และแบบ "{name}" (ไม่รวมป้ายเลขทางหลวง)
const NAME_FIELD = /"name([:_][\w-]+)?"|\{name([:_][\w-]+)?\}/;

interface SymbolProbe {
  id: string;
  type?: string;
  source?: string;
  layout?: { "text-field"?: unknown };
}

/** รหัสชั้นป้ายชื่อของผู้ให้ไทล์หลักที่ต้องเปลี่ยนเป็นชื่อไทย (ไม่แตะชั้นของผู้เรียก) */
export function nameLabelLayers(style: StyleProbe | undefined): string[] {
  const layers = (style?.layers ?? []) as ReadonlyArray<SymbolProbe>;
  return layers
    .filter((layer) => {
      const field = layer.layout?.["text-field"];
      return (
        layer.type === "symbol" &&
        field !== undefined &&
        providerOf(style?.sources?.[layer.source ?? ""]) === "primary" &&
        NAME_FIELD.test(JSON.stringify(field))
      );
    })
    .map((layer) => layer.id);
}
