import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BLOCKED_PROTOCOL,
  BLOCKED_URL,
  createMapHostFilter,
  isAllowedMapUrl,
  registerBlockedProtocol,
} from "../host-filter";
import { FALLBACK_STYLE, MAP_HOSTS, PRIMARY_STYLE } from "../styles";

const ORIGIN = "http://127.0.0.1:4173";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isAllowedMapUrl", () => {
  it("รายการโฮสต์มีเฉพาะสองผู้ให้ไทล์", () => {
    expect(MAP_HOSTS).toEqual(["tiles.openfreemap.org", "tile.openstreetmap.org"]);
  });

  it.each([
    PRIMARY_STYLE,
    "https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf",
    "https://tiles.openfreemap.org:443/planet",
    "HTTPS://TILES.OPENFREEMAP.ORG/planet",
    FALLBACK_STYLE.sources.osm.tiles[0].replace("{z}/{x}/{y}", "12/3190/1890"),
    `${ORIGIN}/api/incidents`,
    "/assets/sprite.png",
    "relative/path.json",
    `blob:${ORIGIN}/0b8f-uuid`,
  ])("อนุญาต %s", (url) => {
    expect(isAllowedMapUrl(url, ORIGIN)).toBe(true);
  });

  it.each([
    // โฮสต์ปลอมที่คล้ายของจริง
    "https://tiles.openfreemap.org.evil.com/styles/liberty",
    "https://tile.openstreetmap.org.evil.com/1/2/3.png",
    "https://evil-tiles.openfreemap.org/x",
    "https://eviltile.openstreetmap.org/x",
    "https://a.tile.openstreetmap.org/1/2/3.png",
    "https://sub.tiles.openfreemap.org/x",
    "https://openfreemap.org/x",
    "https://openstreetmap.org/x",
    "https://www.openstreetmap.org/x",
    "https://tiles.openfreemap.com/x",
    "https://tiles-openfreemap.org/x",
    "https://tiles.openfreemap.org./x",
    // อักษรซีริลลิกแทน o
    "https://tiles.openfreemap.оrg/x",
    // ชื่อจริงอยู่ผิดตำแหน่งของ URL
    "https://tiles.openfreemap.org@evil.com/x",
    "https://tiles.openfreemap.org:443@evil.com/x",
    "https://evil.com\\@tiles.openfreemap.org/x",
    "https://evil.com/tiles.openfreemap.org",
    "https://evil.com/?u=https://tile.openstreetmap.org",
    "https://evil.com#tiles.openfreemap.org",
    "//evil.com/x",
    "\\\\evil.com\\x",
    // โปรโตคอลหรือพอร์ตผิด
    "http://tiles.openfreemap.org/x",
    "http://tile.openstreetmap.org/1/2/3.png",
    "https://tiles.openfreemap.org:8443/x",
    "ws://tiles.openfreemap.org/x",
    "wss://tiles.openfreemap.org/x",
    "ftp://tiles.openfreemap.org/x",
    "data:text/plain,hi",
    "javascript:alert(1)",
    "file:///etc/hosts",
    "pmtiles://https://tiles.openfreemap.org/x",
    "blob:https://evil.com/uuid",
    // ต้นทางใกล้เคียง
    "http://127.0.0.1:8000/api",
    "http://localhost:4173/api",
    "https://[invalid",
  ])("ปฏิเสธ %s", (url) => {
    expect(isAllowedMapUrl(url, ORIGIN)).toBe(false);
  });
});

describe("createMapHostFilter", () => {
  it("คืน URL เดิมเมื่ออนุญาต และไม่ log", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(createMapHostFilter(ORIGIN)(PRIMARY_STYLE)).toEqual({ url: PRIMARY_STYLE });
    expect(warn).not.toHaveBeenCalled();
  });

  it("ปฏิเสธแล้วคืนโปรโตคอลภายใน ไม่มีส่วนของ URL เดิมทั้งในผลและ log", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = createMapHostFilter(ORIGIN)("https://evil.com/secret?lat=13.75&k=abc");
    expect(result).toEqual({ url: BLOCKED_URL });
    expect(warn.mock.calls).toEqual([
      [{ event: "map.blocked-request", code: "E-UI-MAP-BLOCKED-HOST" }],
    ]);
  });

  it("ไม่ส่ง origin ใช้ window.location.origin", () => {
    const url = `${window.location.origin}/x`;
    expect(createMapHostFilter()(url)).toEqual({ url });
  });
});

describe("registerBlockedProtocol", () => {
  it("ลงทะเบียนโปรโตคอลที่ล้มทันทีด้วยรหัส", async () => {
    const addProtocol = vi.fn();
    registerBlockedProtocol({ addProtocol });
    expect(addProtocol).toHaveBeenCalledWith(BLOCKED_PROTOCOL, expect.any(Function));
    expect(BLOCKED_URL.startsWith(`${BLOCKED_PROTOCOL}://`)).toBe(true);
    const handler = addProtocol.mock.calls[0][1] as () => Promise<never>;
    await expect(handler()).rejects.toThrow("E-UI-MAP-BLOCKED-HOST");
  });
});
