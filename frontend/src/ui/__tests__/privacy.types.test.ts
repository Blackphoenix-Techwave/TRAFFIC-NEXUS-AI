import { describe, expect, expectTypeOf, it } from "vitest";
import type { CommuteCardProps } from "../components/route";
import type { NavHudProps } from "../components/nav-hud";
import type { LocationRowProps } from "../components/voting";

// NFR5.1: คอมโพเนนต์ที่แสดงตำแหน่งหรือการนำทางรับเฉพาะข้อความและค่าที่คำนวณแล้ว ไม่รับพิกัด
// ไฟล์นี้ตรวจด้วย `tsc --noEmit`: ถ้ามีใครเพิ่มฟิลด์พิกัด typecheck จะล้ม
describe("ความเป็นส่วนตัว: props ไม่มีฟิลด์พิกัด (ชนิด)", () => {
  const FORBIDDEN = ["lat", "lng", "coords", "location"] as const;

  it("NavHudProps ไม่มี lat, lng, coords, location", () => {
    expectTypeOf<NavHudProps>().not.toHaveProperty("lat");
    expectTypeOf<NavHudProps>().not.toHaveProperty("lng");
    expectTypeOf<NavHudProps>().not.toHaveProperty("coords");
    expectTypeOf<NavHudProps>().not.toHaveProperty("location");
    expect(FORBIDDEN).toHaveLength(4);
  });

  it("LocationRowProps ไม่มี lat, lng, coords, location", () => {
    expectTypeOf<LocationRowProps>().not.toHaveProperty("lat");
    expectTypeOf<LocationRowProps>().not.toHaveProperty("lng");
    expectTypeOf<LocationRowProps>().not.toHaveProperty("coords");
    expectTypeOf<LocationRowProps>().not.toHaveProperty("location");
    expectTypeOf<LocationRowProps>().toHaveProperty("place");
  });

  it("CommuteCardProps ไม่มี lat, lng, coords, location", () => {
    expectTypeOf<CommuteCardProps>().not.toHaveProperty("lat");
    expectTypeOf<CommuteCardProps>().not.toHaveProperty("lng");
    expectTypeOf<CommuteCardProps>().not.toHaveProperty("coords");
    expectTypeOf<CommuteCardProps>().not.toHaveProperty("location");
    expectTypeOf<CommuteCardProps>().toHaveProperty("mapsUrl");
  });
});
