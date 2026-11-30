import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAP_TEXT } from "../strings";
import { BLANK_MAP_STYLE, FALLBACK_STYLE, PRIMARY_STYLE, THAI_NAME, type StyleProbe } from "../styles";
import { useBasemap, type UseBasemapOptions } from "../useBasemap";
import { primaryStyle } from "./fake-map";

const setup = (options?: UseBasemapOptions) => renderHook(() => useBasemap(options));
type Hook = ReturnType<typeof setup>["result"];
const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

const PRIMARY_SOURCE = { type: "vector", url: "https://tiles.openfreemap.org/planet" };
const FALLBACK_SOURCE = FALLBACK_STYLE.sources.osm;
const CALLER_SOURCE = { type: "geojson", data: "__TN_FIXTURE__" };
const TILE = { tile: {} };
/** ไทล์ที่โหลดสำเร็จ: MapLibre แนบ source ที่ serialize แล้ว (มี url หรือ tiles ของแหล่ง) */
const tileOk = (source: unknown) => ({ dataType: "source", tile: { state: "loaded" }, source });
const TILE_OK = tileOk(PRIMARY_SOURCE);

const probe = (style: StyleProbe | undefined, loaded: boolean | void = true) => ({
  isStyleLoaded: () => loaded,
  getStyle: () => style,
  setLayoutProperty: vi.fn(),
});
/** แผนที่ที่โหลด style ของแหล่งปัจจุบันเสร็จแล้ว */
const progress = (hook: Hook) => {
  const style = hook.current.state === "fallback" ? FALLBACK_STYLE : primaryStyle();
  act(() => hook.current.onProgress(probe(style)));
};

/** jsdom ไม่ซ่อนแท็บเอง: ทับค่าบน document แล้วยิง visibilitychange */
const setVisibility = (value: DocumentVisibilityState) =>
  act(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  });

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  delete (document as unknown as Record<string, unknown>).visibilityState;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useBasemap: สถานะและเวลา", () => {
  it("เริ่มที่ loadingPrimary ใช้ style หลักและข้อความผู้ให้ไทล์หลัก", () => {
    const { result } = setup();
    expect(result.current).toMatchObject({
      state: "loadingPrimary",
      round: 0,
      mapStyle: PRIMARY_STYLE,
      tilesText: MAP_TEXT.tiles.primary,
    });
  });

  it("โหลดทัน: เป็น primary และ timer ไม่ทำงานต่อ", () => {
    const { result } = setup();
    progress(result);
    expect(result.current.state).toBe("primary");
    tick(60_000);
    expect(result.current).toMatchObject({ state: "primary", round: 0 });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("19999ms ยังรอ, 20000ms ไป fallback, อีก 20000ms ไป blank แล้วหยุด", () => {
    const { result } = setup();
    tick(19_999);
    expect(result.current.state).toBe("loadingPrimary");
    tick(1);
    expect(result.current).toMatchObject({
      state: "fallback",
      round: 1,
      mapStyle: FALLBACK_STYLE,
      tilesText: MAP_TEXT.tiles.fallback,
    });
    tick(19_999);
    expect(result.current.state).toBe("fallback");
    tick(1);
    expect(result.current).toMatchObject({
      state: "blank",
      round: 2,
      mapStyle: BLANK_MAP_STYLE,
      tilesText: MAP_TEXT.tiles.none,
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fallback ที่โหลดสำเร็จคงอยู่ที่ fallback ไม่หมดเวลา", () => {
    const { result } = setup();
    tick(20_000);
    progress(result);
    tick(60_000);
    expect(result.current).toMatchObject({ state: "fallback", round: 1 });
  });

  it.each([
    ["style ยังโหลดไม่ครบ", probe(primaryStyle(), false)],
    // ไม่ส่ง undefined ผ่าน probe เพราะจะกลายเป็นค่าตั้งต้น true
    ["isStyleLoaded คืน undefined", { ...probe(primaryStyle()), isStyleLoaded: () => undefined }],
    ["ยังไม่มี style", probe(undefined)],
    ["style ของแหล่งสำรอง", probe(FALLBACK_STYLE)],
    ["style ว่าง", probe(BLANK_MAP_STYLE)],
    ["มีเฉพาะชั้นของผู้เรียก", probe({ sources: { caller: CALLER_SOURCE } })],
  ])("onProgress ไม่นับเมื่อ %s", (_name, map) => {
    const { result } = setup();
    act(() => result.current.onProgress(map));
    expect(result.current.state).toBe("loadingPrimary");
    tick(20_000);
    expect(result.current.state).toBe("fallback");
  });

  it("style หลักที่ยังติดตั้งค้างหลังสลับ ไม่นับว่าแหล่งสำรองโหลดเสร็จ", () => {
    const { result } = setup();
    tick(20_000);
    act(() => result.current.onProgress(probe(primaryStyle())));
    tick(20_000);
    expect(result.current.state).toBe("blank");
  });

  it("onProgress ที่จับไว้จากรอบก่อนไม่มีผลกับรอบใหม่", () => {
    const { result } = setup();
    const stale = result.current;
    tick(20_000);
    act(() => stale.onProgress(probe(primaryStyle())));
    tick(20_000);
    expect(result.current.state).toBe("blank");
  });

  it("retry จาก blank กลับ loadingPrimary รอบใหม่ ตั้งเวลาใหม่ และโหลดสำเร็จได้", () => {
    const { result } = setup();
    tick(20_000);
    tick(20_000);
    act(() => result.current.retry());
    expect(result.current).toMatchObject({
      state: "loadingPrimary",
      round: 3,
      mapStyle: PRIMARY_STYLE,
      tilesText: MAP_TEXT.tiles.primary,
    });
    tick(19_999);
    expect(result.current.state).toBe("loadingPrimary");
    progress(result);
    expect(result.current.state).toBe("primary");
  });
});

describe("useBasemap: ข้อผิดพลาด", () => {
  it("error ที่ไม่ใช่ไทล์และไม่มีแหล่ง (style ล้ม) ก่อนโหลดเสร็จ สลับทันที", () => {
    const { result } = setup();
    act(() => result.current.onError({ error: { name: "Error" } }));
    expect(result.current.state).toBe("fallback");
  });

  it("หลังโหลดเสร็จ error ที่ไม่ใช่ไทล์ไม่สลับ", () => {
    const { result } = setup();
    progress(result);
    act(() => result.current.onError({ source: PRIMARY_SOURCE }));
    expect(result.current.state).toBe("primary");
  });

  it("AbortError ไม่นับ", () => {
    const { result } = setup();
    act(() => {
      for (let i = 0; i < 10; i++) {
        result.current.onError({ error: { name: "AbortError" }, tile: {} });
      }
      result.current.onError({ error: { name: "AbortError" } });
    });
    expect(result.current).toMatchObject({ state: "loadingPrimary", round: 0 });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ["ชั้นของผู้เรียก", CALLER_SOURCE],
    ["แหล่งสำรองขณะใช้แหล่งหลัก", FALLBACK_SOURCE],
    ["โฮสต์ปลอม", { url: "https://tiles.openfreemap.org.evil.example/planet" }],
  ])("error จาก%s ไม่นับและไม่ log", (_name, source) => {
    const { result } = setup();
    act(() => {
      result.current.onError({ source });
      for (let i = 0; i < 10; i++) result.current.onError({ source, tile: {} });
    });
    expect(result.current).toMatchObject({ state: "loadingPrimary", round: 0 });
    expect(warn).not.toHaveBeenCalled();
  });

  it("หลังสลับเป็นสำรอง error ของแหล่งหลักไม่นับ แต่ของแหล่งสำรองนับ", () => {
    const { result } = setup({ now: () => 0 });
    tick(20_000);
    act(() => {
      result.current.onError({ source: PRIMARY_SOURCE });
      for (let i = 0; i < 10; i++) result.current.onError({ source: PRIMARY_SOURCE, tile: {} });
    });
    expect(result.current.state).toBe("fallback");
    act(() => {
      for (let i = 0; i < 5; i++) result.current.onError({ source: FALLBACK_SOURCE, tile: {} });
    });
    expect(result.current.state).toBe("blank");
  });

  it("ไทล์ของแหล่งปัจจุบันพลาด 5 ครั้งในช่วงเวลาจึงสลับ", () => {
    let clock = 0;
    const { result } = setup({ now: () => clock });
    progress(result);
    for (let i = 0; i < 4; i++) {
      clock += 1_000;
      act(() => result.current.onError({ ...TILE, source: PRIMARY_SOURCE }));
    }
    expect(result.current.state).toBe("primary");
    clock += 1_000;
    act(() => result.current.onError({ ...TILE, source: PRIMARY_SOURCE }));
    expect(result.current.state).toBe("fallback");
  });

  it("ไทล์พลาดกระจายเกินหน้าต่างเวลาไม่สลับ", () => {
    let clock = 0;
    const { result } = setup({ now: () => clock });
    progress(result);
    for (let i = 0; i < 12; i++) {
      clock += 4_000;
      act(() => result.current.onError(TILE));
    }
    expect(result.current.state).toBe("primary");
  });

  it("หลายเหตุการณ์ไทล์ในชุดเดียวกันสลับแค่ขั้นเดียว", () => {
    const { result } = setup();
    act(() => {
      for (let i = 0; i < 20; i++) result.current.onError(TILE);
    });
    expect(result.current).toMatchObject({ state: "fallback", round: 1 });
  });

  it("onError ที่จับไว้จากรอบก่อนไม่มีผล", () => {
    const { result } = setup();
    const stale = result.current;
    tick(20_000);
    act(() => {
      stale.onError({});
      for (let i = 0; i < 10; i++) stale.onError(TILE);
    });
    expect(result.current).toMatchObject({ state: "fallback", round: 1 });
  });

  it("ไทล์สำเร็จเริ่มนับใหม่ แต่พลาดรัวครบ 5 ครั้งยังถอย", () => {
    const { result } = setup({ now: () => 0 });
    progress(result);
    const fail = (count: number) => {
      for (let i = 0; i < count; i++) act(() => result.current.onError(TILE));
    };
    fail(4);
    act(() => result.current.onData(TILE_OK));
    fail(4);
    expect(result.current.state).toBe("primary");
    fail(1);
    expect(result.current.state).toBe("fallback");
  });

  it("onData ของ GeoJSON, เหตุการณ์อื่น หรือรอบก่อน ไม่ล้างตัวนับ", () => {
    const { result } = setup({ now: () => 0 });
    const stale = result.current;
    act(() => result.current.onError({}));
    for (let i = 0; i < 4; i++) act(() => result.current.onError(TILE));
    act(() => {
      result.current.onData(tileOk(CALLER_SOURCE));
      result.current.onData({ dataType: "style" });
      stale.onData(TILE_OK);
    });
    act(() => result.current.onError(TILE));
    expect(result.current.state).toBe("blank");
  });

  it("log เฉพาะรหัส ไม่มี URL จาก error ของแผนที่", () => {
    const { result } = setup();
    act(() =>
      result.current.onError({
        tile: {},
        source: PRIMARY_SOURCE,
        error: { name: "Error", message: "https://x.example/1/2/3?lat=13.7" } as never,
      }),
    );
    expect(warn).toHaveBeenCalledWith({ event: "map.error", code: "E-UI-MAP-TILE" });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/https|13\.7/);
  });
});

describe("useBasemap: ป้ายชื่อไทยก่อน", () => {
  const label = (hook: Hook, map = probe(primaryStyle(), false)) => {
    act(() => hook.current.onStyleData(map));
    return map.setLayoutProperty;
  };

  it("เปลี่ยนเฉพาะชั้นป้ายชื่อของแหล่งหลักเป็น name:th แล้ว name", () => {
    const { result } = setup();
    const set = label(result);
    expect(THAI_NAME).toEqual(["coalesce", ["get", "name:th"], ["get", "name"]]);
    expect(set.mock.calls).toEqual([
      ["place", "text-field", THAI_NAME],
      ["road-name", "text-field", THAI_NAME],
    ]);
  });

  it("ครั้งเดียวต่อรอบ แม้ styledata มาซ้ำและหลังโหลดเสร็จ", () => {
    const { result } = setup();
    label(result);
    expect(label(result)).not.toHaveBeenCalled();
    progress(result);
    expect(label(result)).not.toHaveBeenCalled();
  });

  it("ทำใหม่หลังลองใหม่", () => {
    const { result } = setup();
    label(result);
    tick(20_000);
    act(() => result.current.retry());
    expect(label(result)).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["ยังไม่มี style", undefined],
    ["style สำรองยังค้าง", FALLBACK_STYLE],
    ["style ว่าง", BLANK_MAP_STYLE],
  ])("%s: ไม่แก้ และยังแก้ได้เมื่อ style หลักมาถึง", (_name, style) => {
    const { result } = setup();
    expect(label(result, probe(style))).not.toHaveBeenCalled();
    expect(label(result)).toHaveBeenCalledTimes(2);
  });

  it("สถานะ fallback และ blank ไม่แก้ป้าย แม้ style หลักยังค้าง", () => {
    const { result } = setup();
    tick(20_000);
    expect(label(result)).not.toHaveBeenCalled();
    tick(20_000);
    expect(label(result)).not.toHaveBeenCalled();
  });
});

describe("useBasemap: นับเวลาเฉพาะแท็บที่มองเห็น", () => {
  it("ซ่อนตั้งแต่เริ่ม: ไม่หมดเวลา จนมองเห็นครบ 20000ms", () => {
    setVisibility("hidden");
    const { result } = setup();
    tick(120_000);
    expect(result.current).toMatchObject({ state: "loadingPrimary", round: 0 });
    setVisibility("visible");
    tick(19_999);
    expect(result.current.state).toBe("loadingPrimary");
    tick(1);
    expect(result.current.state).toBe("fallback");
  });

  it("สลับออกหลายครั้ง: นับสะสมเฉพาะเวลาที่มองเห็น", () => {
    const { result } = setup();
    tick(8_000);
    setVisibility("hidden");
    tick(60_000);
    setVisibility("visible");
    tick(8_000);
    setVisibility("hidden");
    tick(60_000);
    expect(result.current.state).toBe("loadingPrimary");
    setVisibility("visible");
    tick(3_999);
    expect(result.current.state).toBe("loadingPrimary");
    tick(1);
    expect(result.current.state).toBe("fallback");
  });

  it("visibilitychange ซ้ำขณะมองเห็นไม่เริ่มนับใหม่", () => {
    const { result } = setup();
    tick(15_000);
    setVisibility("visible");
    tick(5_000);
    expect(result.current.state).toBe("fallback");
  });

  it("รอบใหม่ที่เริ่มขณะซ่อนไม่นับเวลา", () => {
    const { result } = setup();
    setVisibility("hidden");
    act(() => result.current.onError({}));
    tick(120_000);
    expect(result.current).toMatchObject({ state: "fallback", round: 1 });
  });

  it("ล้าง timer และ listener เมื่อโหลดเสร็จและเมื่อ unmount", () => {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const listeners = (spy: typeof added | typeof removed) =>
      spy.mock.calls.filter(([type]) => type === "visibilitychange").map(([, fn]) => fn);

    const loaded = setup();
    progress(loaded.result);
    expect(listeners(removed)).toEqual(listeners(added));
    setVisibility("hidden");
    setVisibility("visible");
    expect(vi.getTimerCount()).toBe(0);
    loaded.unmount();

    const waiting = setup();
    waiting.unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(listeners(added)).toHaveLength(2);
    expect(listeners(removed)).toEqual(listeners(added));
  });
});

describe("useBasemap: ไทล์พลาดกับการนับว่าโหลดเสร็จ", () => {
  const fail = (hook: Hook, source: unknown = PRIMARY_SOURCE) =>
    act(() => hook.current.onError({ tile: {}, source }));
  const succeed = (hook: Hook, source: unknown = PRIMARY_SOURCE) =>
    act(() => hook.current.onData(tileOk(source)));

  it.each([1, 4])("พลาดอย่างเดียว %s ใบ: ไม่รับ load รอจนหมดเวลาแล้วถอย", (count) => {
    const { result } = setup({ now: () => 0 });
    for (let i = 0; i < count; i++) fail(result);
    progress(result);
    tick(19_999);
    progress(result);
    expect(result.current.state).toBe("loadingPrimary");
    tick(1);
    expect(result.current.state).toBe("fallback");
  });

  it("แหล่งสำรองที่พลาดอย่างเดียวก็ไม่รับ load แล้วถอยเป็นพื้นว่าง", () => {
    const { result } = setup({ now: () => 0 });
    tick(20_000);
    fail(result, FALLBACK_SOURCE);
    progress(result);
    expect(result.current.state).toBe("fallback");
    tick(20_000);
    expect(result.current.state).toBe("blank");
  });

  it("พ้นหน้าต่างนับไทล์แล้วแต่ยังไม่มีไทล์สำเร็จ ก็ยังไม่รับ load", () => {
    const { result } = setup();
    fail(result);
    tick(15_000);
    progress(result);
    expect(result.current.state).toBe("loadingPrimary");
  });

  it.each([
    ["พลาดแล้วสำเร็จ", ["fail", "ok"]],
    ["สำเร็จแล้วพลาด", ["ok", "fail"]],
    ["สำเร็จ พลาด พลาด", ["ok", "fail", "fail"]],
    ["ไม่มีไทล์ให้โหลดเลย", []],
  ])("%s: รับ load", (_name, steps) => {
    const { result } = setup({ now: () => 0 });
    for (const step of steps) (step === "ok" ? succeed : fail)(result);
    progress(result);
    expect(result.current.state).toBe("primary");
    tick(60_000);
    expect(result.current.state).toBe("primary");
  });

  it.each([
    ["raster ของผู้เรียก", { type: "raster", tiles: ["https://caller.example/{z}.png"] }],
    ["vector ของผู้เรียก", { type: "vector", url: "https://caller.example/t.json" }],
    ["GeoJSON ของผู้เรียก", CALLER_SOURCE],
    ["แหล่งสำรองขณะรอแหล่งหลัก", FALLBACK_SOURCE],
  ])("ไทล์สำเร็จของ%s ไม่นับ", (_name, source) => {
    const { result } = setup({ now: () => 0 });
    succeed(result, source);
    fail(result);
    succeed(result, source);
    progress(result);
    expect(result.current.state).toBe("loadingPrimary");
  });

  it("ไทล์สำเร็จของแหล่งก่อนหน้าไม่นับหลังสลับเป็นสำรอง", () => {
    const { result } = setup({ now: () => 0 });
    tick(20_000);
    fail(result, FALLBACK_SOURCE);
    succeed(result, PRIMARY_SOURCE);
    progress(result);
    expect(result.current.state).toBe("fallback");
    tick(20_000);
    expect(result.current.state).toBe("blank");
  });

  it("ความสำเร็จของรอบก่อนไม่ติดไปรอบใหม่", () => {
    const { result } = setup({ now: () => 0 });
    succeed(result);
    act(() => result.current.onError({}));
    expect(result.current.state).toBe("fallback");
    fail(result, FALLBACK_SOURCE);
    progress(result);
    tick(20_000);
    expect(result.current.state).toBe("blank");
  });
});

describe("useBasemap: error ที่ไม่มีทั้งไทล์และแหล่ง", () => {
  const error = (hook: Hook, style: StyleProbe | undefined) =>
    act(() => hook.current.onError({ target: probe(style, false) }));

  it.each([
    ["ยังไม่มี style", undefined],
    ["style ของแหล่งก่อนหน้า", FALLBACK_STYLE],
    ["style ว่าง", BLANK_MAP_STYLE],
  ])("%s: ถือว่า style ล้ม ถอยทันที", (_name, style) => {
    const { result } = setup();
    error(result, style);
    expect(result.current.state).toBe("fallback");
  });

  it("ไม่มี target: ถอยทันที", () => {
    const { result } = setup();
    act(() => result.current.onError({}));
    expect(result.current.state).toBe("fallback");
  });

  it("style ปัจจุบันติดตั้งแล้ว: ไม่ถอย log เฉพาะรหัส และ timeout ยังดูแล", () => {
    const { result } = setup();
    error(result, primaryStyle());
    expect(result.current).toMatchObject({ state: "loadingPrimary", round: 0 });
    expect(warn).toHaveBeenCalledWith({ event: "map.error", code: "E-UI-MAP-SOURCE" });
    tick(20_000);
    expect(result.current.state).toBe("fallback");
    error(result, FALLBACK_STYLE);
    expect(result.current.state).toBe("fallback");
    progress(result);
    expect(result.current).toMatchObject({ state: "fallback", round: 1 });
  });

  it("style ปัจจุบันติดตั้งแล้ว: error นี้ไม่ขวางการนับว่าโหลดเสร็จ", () => {
    const { result } = setup();
    error(result, primaryStyle());
    progress(result);
    expect(result.current.state).toBe("primary");
  });

  it("TileJSON ของแหล่งปัจจุบันล้ม (มี source ไม่มีไทล์): ถอยแม้ style ติดตั้งแล้ว", () => {
    const { result } = setup();
    act(() =>
      result.current.onError({ source: PRIMARY_SOURCE, target: probe(primaryStyle(), false) }),
    );
    expect(result.current.state).toBe("fallback");
  });
});
