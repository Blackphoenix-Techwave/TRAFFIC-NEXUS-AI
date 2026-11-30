import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MapRef } from "react-map-gl/maplibre";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromIticEvent, fromUserReport, IncidentPins, PickedPoint, pinLabel, usePickPoint } from "..";
import { ageLong, ageMinutes, ageShort } from "../incidents/age";
import { CLICK_GUARD_MS, inServiceArea, LONG_PRESS_MS } from "../incidents/pick-point";
import { eventMap, ITIC, NOW, REPORT } from "./incident-fixtures";
vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  return {
    Marker: ({ children }: { children?: React.ReactNode }) =>
      React.createElement("div", null, children),
  };
});
const itic = fromIticEvent(ITIC)!;
const user = fromUserReport(REPORT, "รายงานจากผู้ใช้")!;
describe("age", () => {
  it("คำนวณนาทีและกันเวลาอนาคตกับเวลาเสีย", () => {
    expect(ageMinutes("2026-11-30T04:55:00Z", NOW)).toBe(5);
    expect(ageMinutes("2026-11-30T05:10:00Z", NOW)).toBe(0);
    expect(ageMinutes("ไม่ใช่เวลา", NOW)).toBeNull();
  });
  it("ข้อความสั้นและยาว", () => {
    expect(ageShort(5)).toBe("5 น.");
    expect(ageShort(120)).toBe("2 ชม.");
    expect(ageShort(3000)).toBe("2 วัน");
    expect(ageShort(null)).toBe("—");
    expect(ageLong(0)).toBe("เมื่อสักครู่");
    expect(ageLong(5)).toBe("5 นาทีที่แล้ว");
    expect(ageLong(null)).toBe("ไม่ทราบเวลา");
  });
});
describe("ตัวแปลงข้อมูล", () => {
  it("iTIC: พิกัด [lon, lat] ยืนยันแล้ว ชนิดตาม icon", () => {
    expect(itic).toMatchObject({ source: "itic", kind: "accident", at: [100.5, 13.75], confirmed: true });
    expect(fromIticEvent({ ...ITIC, icon: "roadclosed" })?.kind).toBe("construction");
    expect(fromIticEvent({ ...ITIC, icon: "ไม่รู้จัก" })?.kind).toBe("jam");
  });
  it("พิกัดเสียถูกทิ้ง ไม่วางหมุดผิดที่", () => {
    expect(fromIticEvent({ ...ITIC, lat: Number.NaN })).toBeNull();
    expect(fromUserReport({ ...REPORT, lonlat: [Number.NaN, 1] }, "x")).toBeNull();
  });
  it("ผู้ใช้: ยังไม่ยืนยันเป็นค่าเริ่มต้น", () => {
    expect(user).toMatchObject({ source: "user", confirmed: false });
    expect(fromUserReport({ ...REPORT, confirmed: true }, "x")?.confirmed).toBe(true);
  });
});
describe("IncidentPins", () => {
  it("แสดงเหตุทั้งสองที่มาพร้อมป้ายที่มาและอายุ", () => {
    render(<IncidentPins incidents={[itic, user]} now={NOW} />);
    expect(screen.getByText("iTIC · 5 น.")).toBeInTheDocument();
    expect(screen.getByText("ผู้ใช้ · 2 ชม.")).toBeInTheDocument();
  });
  it("ชื่อที่เข้าถึงได้บอกประเภท ที่มา สถานะ และอายุ", () => {
    render(<IncidentPins incidents={[itic, user]} now={NOW} />);
    expect(pinLabel(itic, NOW)).toContain("iTIC ยืนยันแล้ว");
    expect(screen.getByRole("button", { name: /iTIC ยืนยันแล้ว · 5 นาทีที่แล้ว/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /ผู้ใช้ รอยืนยัน · 2 ชั่วโมงที่แล้ว/ })).toBeInTheDocument();
  });
  it("เหตุที่ยังไม่ยืนยันเป็นขอบประ ส่วนที่ยืนยันแล้วไม่ใช่", () => {
    render(<IncidentPins incidents={[itic, user]} now={NOW} />);
    expect(screen.getByRole("button", { name: /ผู้ใช้ รอยืนยัน/ })).toHaveClass("border-dashed");
    expect(screen.getByRole("button", { name: /iTIC ยืนยันแล้ว/ })).not.toHaveClass("border-dashed");
  });
  it("กดหมุดเลือกเหตุ และหมุดที่เลือกมี aria-pressed", async () => {
    const onSelect = vi.fn();
    render(<IncidentPins incidents={[itic]} selectedId={itic.id} onSelect={onSelect} now={NOW} />);
    const pin = screen.getByRole("button", { name: /iTIC/ });
    expect(pin).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(pin);
    expect(onSelect).toHaveBeenCalledWith("itic-9");
  });
  it("ไม่มีเหตุไม่แสดงอะไร", () => {
    const { container } = render(<IncidentPins incidents={[]} now={NOW} />);
    expect(container).toBeEmptyDOMElement();
  });
});
describe("PickedPoint", () => {
  it("แสดงเมื่อมีจุด ไม่แสดงเมื่อไม่มี และไม่พิมพ์พิกัดลงจอ", () => {
    const { rerender, container } = render(<PickedPoint point={null} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<PickedPoint point={[100.5, 13.75]} />);
    expect(screen.getByRole("img", { name: "จุดที่เลือกแจ้งเหตุ" })).toBeInTheDocument();
    expect(container).not.toHaveTextContent("100.5");
  });
});
describe("inServiceArea", () => {
  it("ในและนอกพื้นที่บริการ", () => {
    expect(inServiceArea([100.5, 13.75])).toBe(true);
    expect(inServiceArea([100.0, 13.75])).toBe(false);
    expect(inServiceArea([100.5, 14.5])).toBe(false);
  });
});
describe("usePickPoint", () => {
  const inside = { lng: 100.5, lat: 13.75 };
  const setup = () => {
    const map = eventMap();
    const onPick = vi.fn();
    const onOutOfArea = vi.fn();
    const hook = renderHook(() => usePickPoint(map as unknown as MapRef, { onPick, onOutOfArea }));
    return { map, onPick, onOutOfArea, ...hook };
  };
  const press = (map: ReturnType<typeof eventMap>, at = inside, points = [{ x: 10, y: 10 }]) =>
    map.emit("touchstart", { lngLat: at, points });
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("กดค้างครบเวลาส่งจุดเป็น [lon, lat]", () => {
    const { map, onPick } = setup();
    press(map);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 1));
    expect(onPick).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onPick).toHaveBeenCalledWith([100.5, 13.75]);
  });
  it("ปล่อยนิ้วก่อนเวลาไม่เลือก", () => {
    const { map, onPick } = setup();
    press(map);
    map.emit("touchend");
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(onPick).not.toHaveBeenCalled();
  });
  it("นิ้วขยับ (ลากแผนที่) ไม่เลือก", () => {
    const { map, onPick } = setup();
    press(map);
    map.emit("touchmove", { points: [{ x: 40, y: 10 }] });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(onPick).not.toHaveBeenCalled();
  });
  it("ขยับเล็กน้อยยังนับเป็นกดค้าง", () => {
    const { map, onPick } = setup();
    press(map);
    map.emit("touchmove", { points: [{ x: 13, y: 12 }] });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(onPick).toHaveBeenCalledTimes(1);
  });
  it("สองนิ้ว (ซูม) ไม่เลือก", () => {
    const { map, onPick } = setup();
    press(map, inside, [{ x: 1, y: 1 }, { x: 50, y: 50 }]);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS * 2));
    expect(onPick).not.toHaveBeenCalled();
  });
  it("คลิกขวาเลือกจุดและกันเมนูของเบราว์เซอร์", () => {
    const { map, onPick } = setup();
    const preventDefault = vi.fn();
    map.emit("contextmenu", { lngLat: inside, originalEvent: { preventDefault } });
    expect(preventDefault).toHaveBeenCalled();
    expect(onPick).toHaveBeenCalledWith([100.5, 13.75]);
  });
  it("contextmenu ที่ตามหลังกดค้างไม่เลือกซ้ำ", () => {
    const { map, onPick } = setup();
    press(map);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    map.emit("contextmenu", { lngLat: inside });
    expect(onPick).toHaveBeenCalledTimes(1);
  });
  it("จุดนอกพื้นที่บริการไม่ส่งให้ฟอร์ม", () => {
    const { map, onPick, onOutOfArea } = setup();
    map.emit("contextmenu", { lngLat: { lng: 99, lat: 13.75 } });
    expect(onPick).not.toHaveBeenCalled();
    expect(onOutOfArea).toHaveBeenCalledWith([99, 13.75]);
  });
  it("หลังเลือกจุด ดักคลิกช่วงสั้น ๆ กันนิ้วที่ปล่อยโดนปุ่มเมนู แล้วปล่อยให้คลิกได้ตามปกติ", () => {
    const { map } = setup();
    const button = document.createElement("button");
    const onClick = vi.fn();
    button.addEventListener("click", onClick);
    document.body.append(button);
    map.emit("contextmenu", { lngLat: inside });
    button.click();
    expect(onClick).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(CLICK_GUARD_MS + 1));
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    button.remove();
  });
  it("ไม่ดักคลิกถ้ายังไม่ได้เลือกจุด", () => {
    setup();
    const button = document.createElement("button");
    const onClick = vi.fn();
    button.addEventListener("click", onClick);
    document.body.append(button);
    button.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    button.remove();
  });
  it("เลิกใช้แล้วถอดตัวฟังทั้งหมด และไม่มีแผนที่ก็ไม่พัง", () => {
    const { map, unmount } = setup();
    expect(map.count()).toBeGreaterThan(0);
    unmount();
    expect(map.count()).toBe(0);
    expect(() => renderHook(() => usePickPoint(null, { onPick: vi.fn() }))).not.toThrow();
  });
});
