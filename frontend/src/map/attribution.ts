// แหล่งข้อมูลที่แผนที่ใช้จริง (OSM พื้นหลังและถนน, iTIC หมุดเหตุ, Open-Meteo อากาศ) (ไม่รวมรายการ `tiles` ซึ่ง MapPanel ส่งแยกตามแหล่งพื้นหลัง)
import type { Attribution } from "@/api/types";
import { ATTRIBUTION_TEXT } from "@/strings";
import { MAP_TEXT } from "./strings";

const MAP_SOURCES: Attribution[] = [
  {
    source: "osm",
    text: ATTRIBUTION_TEXT.osm,
    licence: "ODbL",
    url: "https://www.openstreetmap.org/copyright",
    required_display: true,
  },
  {
    source: "itic",
    text: ATTRIBUTION_TEXT.itic,
    licence: "CC-BY 4.0",
    url: "https://iticfoundation.org/",
    required_display: true,
  },
  {
    source: "open-meteo",
    text: MAP_TEXT.openMeteo,
    licence: "CC-BY 4.0",
    url: "https://open-meteo.com/",
    required_display: true,
  },
];

/**
 * รายการสำหรับ AttributionBar ต้องไม่ว่างเสมอ เพราะคอมโพเนนต์จะถอยไปใช้ข้อความสำรองซึ่งมี iTIC
 * `catalogue` คือรายการจาก API (null = ยังไม่มี) รายการแหล่งเดียวกันใช้ของ API แทนค่าในเครื่อง
 */
export function attributionEntries(catalogue: Attribution[] | null): Attribution[] {
  const fromApi = catalogue ?? [];
  const own = MAP_SOURCES.filter((mine) => !fromApi.some((e) => e.source === mine.source));
  return [...own, ...fromApi];
}
