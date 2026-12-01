import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MapRef } from "react-map-gl/maplibre";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CenterMark, fromApiIncident, fromApiIncidents, IncidentPins, PickedPoint, pickAt, pickCenter, pinLabel, useIncidents, usePickPoint } from "..";
import { ageLong, ageMinutes, ageShort } from "../incidents/age";
import { CLICK_GUARD_MS, inServiceArea, LONG_PRESS_MS } from "../incidents/pick-point";
import { API_ITIC, API_USER, eventMap, NOW } from "./incident-fixtures";
vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  return {
    Marker: ({ children }: { children?: React.ReactNode }) =>
      React.createElement("div", null, children),
  };
});
const itic = fromApiIncident(API_ITIC)!;
const user = fromApiIncident(API_USER)!;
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
describe("ตัวแปลงข้อมูลจาก API", () => {
  it("iTIC: พิกัด [lon, lat] ยืนยันแล้ว ชนิดตาม kind", () => {
    expect(itic).toMatchObject({ id: "itic-9", source: "itic", kind: "accident", kindTh: "อุบัติเหตุ", at: [100.5, 13.75], confirmed: true });
    expect(fromApiIncident({ ...API_ITIC, kind: "roadclosed" })).toMatchObject({ kind: "construction", kindTh: "ปิดถนน" });
    expect(fromApiIncident({ ...API_ITIC, kind: "brokendown" })).toMatchObject({ kind: "jam", kindTh: "รถเสีย" });
  });
  it("ชนิดที่ไม่รู้จักหรือ null ใช้หมุด jam และข้อความทั่วไป ไม่แต่งชนิด", () => {
    expect(fromApiIncident({ ...API_ITIC, kind: "fire" })).toMatchObject({ kind: "jam", kindTh: "เหตุอื่น ๆ" });
    expect(fromApiIncident({ ...API_USER, kind: null })).toMatchObject({ kind: "jam" });
  });
  it("ผู้ใช้: ยังไม่ยืนยัน (unconfirmed) เป็นขอบประ", () => {
    expect(user).toMatchObject({ id: "u-ab12cd34", source: "user", kind: "flood", confirmed: false });
  });
  it("เหตุที่ AI คัดทิ้ง (dismissed) ไม่แสดงบนแผนที่", () => {
    expect(fromApiIncident({ ...API_USER, status: "dismissed" })).toBeNull();
  });
  it("ข้อมูลผิดรูปถูกทิ้ง ไม่วางหมุดผิดที่", () => {
    for (const bad of [null, 5, {}, { ...API_ITIC, id: "" }, { ...API_ITIC, source: "x" },
      { ...API_ITIC, lonlat: [Number.NaN, 1] }, { ...API_ITIC, lonlat: [1] }, { ...API_ITIC, lonlat: ["1", "2"] }]) {
      expect(fromApiIncident(bad)).toBeNull();
    }
    expect(fromApiIncidents("ไม่ใช่รายการ")).toEqual([]);
    expect(fromApiIncidents([API_ITIC, null, API_USER])).toHaveLength(2);
  });
  it("roadName: เก็บชื่อถนน ค่าว่างหรือไม่ใช่ข้อความเป็น null", () => {
    expect(fromApiIncident({ ...API_ITIC, roadName: " ถนนพระราม 4 " })?.roadName).toBe("ถนนพระราม 4");
    expect(fromApiIncident({ ...API_ITIC, roadName: null })?.roadName).toBeNull();
    expect(fromApiIncident({ ...API_ITIC, roadName: "  " })?.roadName).toBeNull();
    expect(fromApiIncident({ ...API_ITIC, roadName: 5 })?.roadName).toBeNull();
  });
  it("ไม่มี unconfirmed ที่เป็น false ชัดเจน นับเป็นยังไม่ยืนยัน", () => {
    expect(fromApiIncident({ ...API_ITIC, unconfirmed: undefined })?.confirmed).toBe(false);
  });
});
describe("useIncidents", () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());
  const ok = (extra = {}) => ({ incidents: [API_ITIC, API_USER], itic: { status: "live", stale: false }, ...extra });
  it("โหลดแล้วได้หมุด และสถานะ ok", async () => {
    const fetcher = vi.fn().mockResolvedValue(ok());
    const { result } = renderHook(() => useIncidents(fetcher, 1000));
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ok"));
    expect(result.current.incidents.map((i) => i.id)).toEqual(["itic-9", "u-ab12cd34"]);
    expect(result.current).toMatchObject({ iticStale: false, iticDown: false });
  });
  it("ดึงซ้ำตามรอบ และหยุดเมื่อเลิกใช้", async () => {
    const fetcher = vi.fn().mockResolvedValue(ok());
    const { unmount } = renderHook(() => useIncidents(fetcher, 1000));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(fetcher.mock.calls.length).toBeGreaterThanOrEqual(3);
    unmount();
    const n = fetcher.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(fetcher).toHaveBeenCalledTimes(n);
  });
  it("ฟีด iTIC เก่าหรือล่ม บอกสถานะให้ผู้เรียก", async () => {
    const stale = renderHook(() => useIncidents(vi.fn().mockResolvedValue(ok({ itic: { status: "live", stale: true } })), 1000));
    await waitFor(() => expect(stale.result.current.iticStale).toBe(true));
    const down = renderHook(() => useIncidents(vi.fn().mockResolvedValue(ok({ incidents: [API_USER], itic: { status: "unavailable", stale: false } })), 1000));
    await waitFor(() => expect(down.result.current.iticDown).toBe(true));
    expect(down.result.current.incidents).toHaveLength(1);
  });
  it("ล้มเหลวแล้วคงหมุดชุดล่าสุดและบอก error โดยไม่ส่งข้อความดิบ", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(ok()).mockRejectedValue(new Error("__TN_FIXTURE__ raw"));
    const { result } = renderHook(() => useIncidents(fetcher, 1000));
    await waitFor(() => expect(result.current.status).toBe("ok"));
    await act(() => vi.advanceTimersByTimeAsync(1100));
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.incidents).toHaveLength(2);
    expect(JSON.stringify(result.current)).not.toContain("raw");
  });
  it("คำตอบผิดรูปไม่ทำให้พัง", async () => {
    const { result } = renderHook(() => useIncidents(vi.fn().mockResolvedValue({}), 1000));
    await waitFor(() => expect(result.current.status).toBe("ok"));
    expect(result.current.incidents).toEqual([]);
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
  it("มีชื่อถนนบอกว่า ใกล้ ถนนนั้น ไม่มีก็ไม่ใส่", () => {
    const withRoad = fromApiIncident({ ...API_ITIC, roadName: "ถนนพระราม 4" })!;
    expect(pinLabel(withRoad, NOW)).toContain("ใกล้ ถนนพระราม 4");
    expect(pinLabel(itic, NOW)).not.toContain("ใกล้");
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
describe("pickCenter (ทางเลือกแทนการกดค้าง)", () => {
  const at = (lng: number, lat: number) => ({ getCenter: () => ({ lng, lat }) });
  it("ส่งจุดกลางแผนที่เป็น [lon, lat]", () => {
    const onPick = vi.fn();
    pickCenter(at(100.5, 13.75), { onPick });
    expect(onPick).toHaveBeenCalledWith([100.5, 13.75]);
  });
  it("จุดกลางนอกพื้นที่บริการไม่ส่งให้ฟอร์ม", () => {
    const onPick = vi.fn();
    const onOutOfArea = vi.fn();
    pickCenter(at(99, 13.75), { onPick, onOutOfArea });
    expect(onPick).not.toHaveBeenCalled();
    expect(onOutOfArea).toHaveBeenCalledWith([99, 13.75]);
  });
  it("pickAt: ตำแหน่งของฉันในพื้นที่ส่งให้ฟอร์ม นอกพื้นที่ไม่ส่ง", () => {
    const onPick = vi.fn();
    const onOutOfArea = vi.fn();
    pickAt([100.5, 13.75], { onPick, onOutOfArea });
    pickAt([98, 8], { onPick, onOutOfArea });
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onOutOfArea).toHaveBeenCalledWith([98, 8]);
  });
  it("ไม่มีแผนที่ไม่ทำอะไร", () => {
    const onPick = vi.fn();
    pickCenter(null, { onPick });
    expect(onPick).not.toHaveBeenCalled();
  });
  it("เครื่องหมายจุดกลางไม่รับการแตะ", () => {
    render(<CenterMark />);
    expect(screen.getByRole("img", { name: "จุดกลางแผนที่" })).toHaveClass("pointer-events-none");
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
