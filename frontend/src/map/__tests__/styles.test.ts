import { afterEach, describe, expect, it, vi } from "vitest";

import { logger, safeCode } from "../logger";
import {
  BLANK_MAP_STYLE,
  FALLBACK_STYLE,
  nameLabelLayers,
  providerFor,
  providerOf,
  providerOfStyle,
  styleFor,
} from "../styles";
import { primaryStyle } from "./fake-map";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ผู้ให้ไทล์", () => {
  it.each([
    [{ url: "https://tiles.openfreemap.org/planet" }, "primary"],
    [{ tiles: ["https://tiles.openfreemap.org/x/{z}.png"] }, "primary"],
    [FALLBACK_STYLE.sources.osm, "fallback"],
    [{ url: "https://tiles.openfreemap.org.evil.example/planet" }, null],
    [{ url: "http://tiles.openfreemap.org/planet" }, null],
    [{ url: "https://evil.example/https://tiles.openfreemap.org/" }, null],
    [{ type: "geojson" }, null],
    [undefined, null],
    [null, null],
  ])("providerOf(%o) = %s", (source, expected) => {
    expect(providerOf(source)).toBe(expected);
  });

  it("providerOfStyle ข้ามชั้นของผู้เรียก และพื้นว่างไม่มีผู้ให้", () => {
    expect(
      providerOfStyle({ sources: { a: { type: "geojson" }, ...FALLBACK_STYLE.sources } }),
    ).toBe("fallback");
    expect(providerOfStyle(primaryStyle())).toBe("primary");
    expect(providerOfStyle(BLANK_MAP_STYLE)).toBeNull();
    expect(providerOfStyle(undefined)).toBeNull();
  });

  it("providerFor และ styleFor ตรงกันทุกสถานะ และคืนค่าตัวเดิม", () => {
    expect(providerFor("loadingPrimary")).toBe("primary");
    expect(providerFor("primary")).toBe("primary");
    expect(providerFor("fallback")).toBe("fallback");
    expect(providerFor("blank")).toBeNull();
    expect(styleFor("loadingPrimary")).toBe(styleFor("primary"));
    expect(styleFor("fallback")).toBe(FALLBACK_STYLE);
    expect(styleFor("blank")).toBe(BLANK_MAP_STYLE);
  });
});

describe("nameLabelLayers", () => {
  it("เฉพาะชั้น symbol ของแหล่งหลักที่ใช้ชื่อ ไม่รวมป้ายเลขทางหลวงและชั้นของผู้เรียก", () => {
    expect(nameLabelLayers(primaryStyle())).toEqual(["place", "road-name"]);
  });

  it.each(["{name:latin}\n{name:nonlatin}", ["get", "name:latin"], "{name_en}"])(
    "จับรูปแบบ %j",
    (field) => {
      const style = {
        sources: primaryStyle().sources,
        layers: [
          { id: "x", type: "symbol", source: "openmaptiles", layout: { "text-field": field } },
        ],
      };
      expect(nameLabelLayers(style)).toEqual(["x"]);
    },
  );

  it("ไม่มี style หรือไม่มีชั้น คืนรายการว่าง", () => {
    expect(nameLabelLayers(undefined)).toEqual([]);
    expect(nameLabelLayers({})).toEqual([]);
  });
});

describe("logger ของแผนที่", () => {
  it.each(["https://x.example", "13.75,100.5", undefined, 5, `E-${"A".repeat(49)}`])(
    "รหัสที่ไม่ตรงรูป %s กลายเป็น E-UNKNOWN",
    (code) => {
      expect(safeCode(code)).toBe("E-UNKNOWN");
    },
  );

  it("พิมพ์เฉพาะเหตุการณ์และรหัส", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    logger.warn("map.error", "https://secret.example");
    logger.warn("map.error");
    expect(warn.mock.calls).toEqual([
      [{ event: "map.error", code: "E-UNKNOWN" }],
      [{ event: "map.error", code: undefined }],
    ]);
  });
});
