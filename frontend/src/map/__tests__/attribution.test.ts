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
  ])("%s: มีเฉพาะ OSM ไม่ว่าง และไม่มี iTIC", (_name, catalogue) => {
    const entries = attributionEntries(catalogue);
    expect(entries.map((e) => e.source)).toEqual(["osm"]);
    expect(entries[0]).toMatchObject({
      text: ATTRIBUTION_TEXT.osm,
      url: "https://www.openstreetmap.org/copyright",
    });
  });

  it("เพิ่มรายการจาก API ต่อจากแหล่งของแผนที่", () => {
    const itic = entry("itic", "iTIC จาก API");
    expect(attributionEntries([itic]).map((e) => e.source)).toEqual(["osm", "itic"]);
    expect(attributionEntries([itic])[1]).toBe(itic);
  });

  it("แหล่งเดียวกันใช้ของ API ไม่ซ้ำ", () => {
    const osm = entry("osm", "OSM จาก API");
    expect(attributionEntries([osm])).toEqual([osm]);
  });
});
