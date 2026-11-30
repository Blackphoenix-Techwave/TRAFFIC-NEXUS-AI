import { describe, expect, it } from "vitest";

import type { Attribution, SourceId } from "@/api/types";
import { ATTRIBUTION_TEXT } from "@/strings";

import { attributionEntries } from "../attribution";
import { MAP_TEXT } from "../strings";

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
    expect(entries.map((e) => e.source)).toEqual(["osm", "itic", "open-meteo"]);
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
    expect(entries[2]).toMatchObject({ text: MAP_TEXT.openMeteo, licence: "CC-BY 4.0", url: "https://open-meteo.com/" });
  });

  it("เพิ่มรายการจาก API ต่อจากแหล่งของแผนที่", () => {
    const tomtom = entry("tomtom", "TomTom จาก API");
    expect(attributionEntries([tomtom]).map((e) => e.source)).toEqual(["osm", "itic", "open-meteo", "tomtom"]);
    expect(attributionEntries([tomtom])[3]).toBe(tomtom);
  });
  it("iTIC จาก API แทนค่าในเครื่อง ไม่ซ้ำ", () => {
    const itic = entry("itic", "iTIC จาก API");
    const entries = attributionEntries([itic]);
    expect(entries.map((e) => e.source)).toEqual(["osm", "open-meteo", "itic"]);
    expect(entries[2]).toBe(itic);
  });

  it("แหล่งเดียวกันใช้ของ API ไม่ซ้ำ", () => {
    const osm = entry("osm", "OSM จาก API");
    expect(attributionEntries([osm]).map((e) => e.source)).toEqual(["itic", "open-meteo", "osm"]);
    expect(attributionEntries([osm]).filter((e) => e.source === "osm")).toEqual([osm]);
  });
});
