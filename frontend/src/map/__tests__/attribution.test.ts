import { describe, expect, it } from "vitest";

import type { Attribution, SourceId } from "@/api/types";
import { ATTRIBUTION_TEXT } from "@/strings";

import { attributionEntries } from "../attribution";

const entry = (source: SourceId, text: string): Attribution => ({
  source,
  text,
  licence: "__TN_FIXTURE__",
  url: null,
  required_display: true,
});

describe("attributionEntries", () => {
  it.each([
    ["ยังไม่มีรายการจาก API", null],
    ["API ส่งรายการว่าง", [] as Attribution[]],
  ])("%s: มี OSM และ iTIC เสมอ ไม่ว่าง", (_name, catalogue) => {
    const entries = attributionEntries(catalogue);
    expect(entries.map((e) => e.source)).toEqual(["osm", "itic"]);
    expect(entries[0]).toMatchObject({
      text: ATTRIBUTION_TEXT.osm,
      url: "https://www.openstreetmap.org/copyright",
    });
    expect(entries[1]).toMatchObject({
      text: ATTRIBUTION_TEXT.itic,
      licence: "CC-BY 4.0",
      url: "https://iticfoundation.org/",
      required_display: true,
    });
  });

  it("เพิ่มรายการจาก API ต่อจากแหล่งของแผนที่", () => {
    const weather = entry("open-meteo", "Open-Meteo จาก API");
    expect(attributionEntries([weather]).map((e) => e.source)).toEqual(["osm", "itic", "open-meteo"]);
    expect(attributionEntries([weather])[2]).toBe(weather);
  });
  it("iTIC จาก API แทนค่าในเครื่อง ไม่ซ้ำ", () => {
    const itic = entry("itic", "iTIC จาก API");
    const entries = attributionEntries([itic]);
    expect(entries.map((e) => e.source)).toEqual(["osm", "itic"]);
    expect(entries[1]).toBe(itic);
  });

  it("แหล่งเดียวกันใช้ของ API ไม่ซ้ำ", () => {
    const osm = entry("osm", "OSM จาก API");
    expect(attributionEntries([osm]).map((e) => e.source)).toEqual(["itic", "osm"]);
    expect(attributionEntries([osm]).filter((e) => e.source === "osm")).toEqual([osm]);
  });
});
