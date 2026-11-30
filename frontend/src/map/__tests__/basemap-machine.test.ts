import { describe, expect, it } from "vitest";

import {
  DEFAULT_BASEMAP_CONFIG,
  INITIAL_BASEMAP,
  isProviderTile,
  reduceBasemap,
  type BasemapAction,
  type BasemapSnapshot,
  type BasemapState,
} from "../basemap-machine";

const run = (actions: BasemapAction[], from: BasemapSnapshot = INITIAL_BASEMAP) =>
  actions.reduce((s, a) => reduceBasemap(s, a), from);

const tile = (round: number, at: number): BasemapAction => ({
  type: "error",
  round,
  tile: true,
  at,
});
const source = (round: number): BasemapAction => ({ type: "error", round, tile: false, at: 0 });
const tiles = (round: number, count: number, start = 0) =>
  Array.from({ length: count }, (_, i) => tile(round, start + i));

const at = (state: BasemapState, loaded = false): BasemapSnapshot => ({
  state,
  round: 3,
  loaded,
  tileFailures: [],
});

describe("reduceBasemap", () => {
  it("ค่าเริ่มต้นและค่า config: รอ 20 วินาที ไทล์พลาด 5 ครั้งใน 10 วินาที", () => {
    expect(INITIAL_BASEMAP).toEqual({
      state: "loadingPrimary",
      round: 0,
      loaded: false,
      tileFailures: [],
    });
    expect(DEFAULT_BASEMAP_CONFIG).toEqual({
      loadTimeoutMs: 20_000,
      tileFailureLimit: 5,
      tileWindowMs: 10_000,
    });
  });

  it("loadingPrimary + load ไปที่ primary โดยรอบเดิม", () => {
    expect(run([{ type: "load", round: 0 }])).toMatchObject({
      state: "primary",
      round: 0,
      loaded: true,
    });
  });

  it("load ซ้ำไม่เปลี่ยนอะไร (คืนตัวเดิม)", () => {
    const loaded = run([{ type: "load", round: 0 }]);
    expect(reduceBasemap(loaded, { type: "load", round: 0 })).toBe(loaded);
  });

  it.each([
    ["timeout", { type: "timeout", round: 0 } as BasemapAction],
    ["error ที่ไม่ใช่ไทล์", source(0)],
  ])("loadingPrimary + %s ไปที่ fallback และเพิ่มรอบ", (_name, action) => {
    expect(run([action])).toEqual({
      state: "fallback",
      round: 1,
      loaded: false,
      tileFailures: [],
    });
  });

  it("fallback + load คงสถานะ fallback", () => {
    expect(reduceBasemap(at("fallback"), { type: "load", round: 3 })).toMatchObject({
      state: "fallback",
      loaded: true,
      round: 3,
    });
  });

  it.each([
    ["timeout", { type: "timeout", round: 3 } as BasemapAction],
    ["error ที่ไม่ใช่ไทล์", source(3)],
  ])("fallback + %s ไปที่ blank", (_name, action) => {
    expect(reduceBasemap(at("fallback"), action)).toMatchObject({ state: "blank", round: 4 });
  });

  it.each(["primary", "fallback"] as const)(
    "%s ที่โหลดแล้ว: timeout และ error ที่ไม่ใช่ไทล์ไม่สลับแหล่ง",
    (state) => {
      const loaded = at(state, true);
      expect(reduceBasemap(loaded, { type: "timeout", round: 3 })).toBe(loaded);
      expect(reduceBasemap(loaded, source(3))).toBe(loaded);
    },
  );

  it.each([
    ["loadingPrimary", false, "fallback"],
    ["primary", true, "fallback"],
    ["fallback", false, "blank"],
    ["fallback", true, "blank"],
  ] as const)("%s (loaded=%s): ไทล์พลาดครบ 5 ครั้งไปที่ %s", (state, loaded, next) => {
    const four = run(tiles(3, 4), at(state, loaded));
    expect(four).toMatchObject({ state, round: 3 });
    expect(four.tileFailures).toHaveLength(4);
    expect(reduceBasemap(four, tile(3, 100))).toEqual({
      state: next,
      round: 4,
      loaded: false,
      tileFailures: [],
    });
  });

  it("ไทล์พลาดที่ห่างกันครบช่วง 10000ms ถูกตัดออกจากการนับ", () => {
    const four = run(tiles(0, 4)); // เวลา 0..3
    const late = reduceBasemap(four, tile(0, 10_000)); // ครั้งที่เวลา 0 หมดอายุพอดี
    expect(late.state).toBe("loadingPrimary");
    expect(late.tileFailures).toEqual([1, 2, 3, 10_000]);
  });

  it("ไทล์พลาดที่ยังอยู่ในช่วง (9999ms) นับรวมและสลับ", () => {
    const four = run(tiles(0, 4));
    expect(reduceBasemap(four, tile(0, 9_999)).state).toBe("fallback");
  });

  it("ไทล์พลาดช้า ๆ ห่างกันเรื่อย ๆ ไม่ทำให้สลับ", () => {
    const slow = Array.from({ length: 20 }, (_, i) => tile(0, i * 3_000));
    expect(run(slow).state).toBe("loadingPrimary");
  });

  it("ไทล์สำเร็จล้างตัวนับ จึงต้องพลาดครบ 5 ครั้งใหม่", () => {
    const loaded: BasemapAction = { type: "tileLoaded", round: 0 };
    const cleared = run([...tiles(0, 4), loaded]);
    expect(cleared).toMatchObject({ state: "loadingPrimary", round: 0, tileFailures: [] });
    expect(run(tiles(0, 4, 10), cleared).state).toBe("loadingPrimary");
    expect(run(tiles(0, 5, 10), cleared).state).toBe("fallback");
  });

  it("พลาดบ้างสำเร็จบ้างสลับกันไม่ทำให้ถอย", () => {
    const mixed = Array.from({ length: 30 }, (_, i): BasemapAction =>
      i % 5 === 4 ? { type: "tileLoaded", round: 0 } : tile(0, i),
    );
    expect(run(mixed)).toMatchObject({ state: "loadingPrimary", round: 0 });
  });

  it("ไทล์สำเร็จขณะไม่มีตัวนับ หรือมาจากรอบอื่น ไม่เปลี่ยนอะไร (คืนตัวเดิม)", () => {
    const clean = at("primary", true);
    expect(reduceBasemap(clean, { type: "tileLoaded", round: 3 })).toBe(clean);
    const dirty = { ...at("fallback"), tileFailures: [1, 2] };
    expect(reduceBasemap(dirty, { type: "tileLoaded", round: 2 })).toBe(dirty);
  });

  it("ใช้ config ที่ส่งเข้ามา", () => {
    const config = { loadTimeoutMs: 1, tileFailureLimit: 1, tileWindowMs: 1 };
    expect(reduceBasemap(INITIAL_BASEMAP, tile(0, 0), config).state).toBe("fallback");
  });

  it("blank เป็นขั้นสุดท้าย: load, error, timeout ของรอบปัจจุบันไม่มีผล", () => {
    const blank = at("blank");
    for (const action of [
      { type: "load", round: 3 },
      { type: "timeout", round: 3 },
      { type: "tileLoaded", round: 3 },
      source(3),
      tile(3, 0),
    ] as BasemapAction[]) {
      expect(reduceBasemap(blank, action)).toBe(blank);
    }
  });

  it.each(["loadingPrimary", "primary", "fallback", "blank"] as const)(
    "retry จาก %s กลับ loadingPrimary รอบใหม่ ล้างตัวนับ",
    (state) => {
      const current = { ...at(state, true), tileFailures: [1, 2] };
      expect(reduceBasemap(current, { type: "retry" })).toEqual({
        state: "loadingPrimary",
        round: 4,
        loaded: false,
        tileFailures: [],
      });
    },
  );

  it.each(["loadingPrimary", "primary", "fallback"] as const)(
    "เหตุการณ์ของรอบก่อนหรือรอบอื่นไม่มีผลกับ %s",
    (state) => {
      const current = at(state);
      for (const round of [0, 2, 4]) {
        for (const action of [
          { type: "load", round },
          { type: "timeout", round },
          source(round),
          tile(round, 0),
        ] as BasemapAction[]) {
          expect(reduceBasemap(current, action)).toBe(current);
        }
      }
    },
  );
});

describe("isProviderTile", () => {
  const loaded = { dataType: "source", tile: { state: "loaded" }, source: { type: "vector" } };

  it.each(["vector", "raster"])("ไทล์ %s ที่โหลดสำเร็จนับ", (type) => {
    expect(isProviderTile({ ...loaded, source: { type } })).toBe(true);
  });

  it.each([
    ["ชั้น GeoJSON ของระบบ", { ...loaded, source: { type: "geojson" } }],
    ["ไทล์ที่พลาด", { ...loaded, tile: { state: "errored" } }],
    ["ข้อมูลของ source ที่ไม่ใช่ไทล์", { dataType: "source", source: { type: "vector" } }],
    ["เหตุการณ์ style", { dataType: "style" }],
    ["ไม่มีเหตุการณ์", undefined],
  ])("%s ไม่นับ", (_name, event) => {
    expect(isProviderTile(event)).toBe(false);
  });
});

describe("reduceBasemap: ไทล์สำเร็จกับการรับ load", () => {
  const success: BasemapAction = { type: "tileLoaded", round: 0 };
  const load: BasemapAction = { type: "load", round: 0 };

  it("มีไทล์พลาดและยังไม่มีไทล์สำเร็จ: ไม่รับ load (คืนตัวเดิม)", () => {
    const failed = run([tile(0, 0)]);
    expect(reduceBasemap(failed, load)).toBe(failed);
  });

  it("ไทล์สำเร็จล้างตัวนับและจดว่าสำเร็จแล้ว จึงรับ load", () => {
    const ok = run([tile(0, 0), success]);
    expect(ok).toMatchObject({ tileSucceeded: true, tileFailures: [] });
    expect(reduceBasemap(ok, load).state).toBe("primary");
  });

  it("สำเร็จแล้วพลาด: ยังรับ load", () => {
    expect(run([success, tile(0, 0), load]).state).toBe("primary");
  });

  it("ไม่มีเหตุการณ์ไทล์เลย: รับ load", () => {
    expect(run([load]).state).toBe("primary");
  });

  it("สำเร็จซ้ำโดยไม่มีอะไรเปลี่ยน คืนตัวเดิม", () => {
    const ok = run([success]);
    expect(reduceBasemap(ok, success)).toBe(ok);
    const loaded = run([load]);
    expect(reduceBasemap(loaded, success)).toBe(loaded);
  });

  it("สลับแหล่งหรือลองใหม่ ล้างความสำเร็จของรอบก่อน", () => {
    const switched = run([success, source(0)]);
    expect(switched.tileSucceeded).toBeFalsy();
    expect(run([success, { type: "retry" }]).tileSucceeded).toBeFalsy();
    expect(run([tile(1, 0), { type: "load", round: 1 }], switched).loaded).toBe(false);
  });

  it("ความสำเร็จจากรอบอื่นไม่นับ", () => {
    const failed = run([tile(0, 0)]);
    expect(reduceBasemap(failed, { type: "tileLoaded", round: 9 })).toBe(failed);
  });
});

