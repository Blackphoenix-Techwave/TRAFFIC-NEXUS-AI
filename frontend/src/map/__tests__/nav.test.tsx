import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { NavigationOverlay, useNavigation } from "..";
import { camera2D, camera3D, MIN_ZOOM_2D, PITCH_3D, ZOOM_3D } from "../nav/camera";
import { bearingDeg, distanceM, nearestOnLine, pointAlong, roadBearingAhead } from "../nav/geo";
import { INITIAL_HEADING, nextHeading } from "../nav/heading";
import { destinationOf, rerouteTrip } from "../nav/reroute";
import {
  hudFor, INITIAL_OFF_ROUTE, OFF_ROUTE_POINTS, parseSteps, prepareRoute, progressOn,
  REROUTE_MIN_INTERVAL_MS, stepOffRoute,
} from "../nav/route-progress";
import { NAV_TEXT } from "../strings";
import { fakeGeo, fakeNavMap, LINE, navTrip, STEPS } from "./nav-fixtures";
vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  return { Marker: ({ children }: { children?: React.ReactNode }) => React.createElement("div", null, children) };
});
const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);
describe("geo", () => {
  it("ระยะและทิศ", () => {
    near(distanceM([100.5, 13.75], [100.51, 13.75]), 1081, 3);
    near(bearingDeg([100.5, 13.75], [100.51, 13.75]), 90, 0.1);
    near(bearingDeg([100.51, 13.75], [100.51, 13.76]), 0, 0.1);
    near(bearingDeg([100.51, 13.76], [100.51, 13.75]), 180, 0.1);
  });
  it("จุดใกล้สุดบนเส้น ระยะห่าง และระยะตามเส้น", () => {
    const n = nearestOnLine(LINE, [100.505, 13.7502])!;
    near(n.distanceM, 22, 2);
    near(n.alongM, 540, 3);
    expect(nearestOnLine([[100.5, 13.75]], [100.5, 13.75])).toBeNull();
  });
  it("จุดตามระยะ ตัดให้อยู่ในเส้น", () => {
    expect(pointAlong(LINE, -10)).toEqual(LINE[0]);
    expect(pointAlong(LINE, 1e9)).toEqual(LINE[2]);
  });
  it("ทิศถนนข้างหน้า 25 ม. เปลี่ยนเมื่อใกล้จุดเลี้ยว และใช้ทิศก่อนหน้าที่ปลายเส้น", () => {
    near(roadBearingAhead(LINE, 100)!, 90, 0.5);
    near(roadBearingAhead(LINE, 1500)!, 0, 0.5);
    near(roadBearingAhead(LINE, 1e9)!, 0, 0.5);
    // คร่อมมุม: ทิศอยู่ระหว่างตะวันออกกับเหนือ
    const corner = roadBearingAhead(LINE, 1070)!;
    expect(corner).toBeGreaterThan(0);
    expect(corner).toBeLessThan(90);
  });
});
describe("camera (pure)", () => {
  const view = { heightPx: 800, obscuredBottomPx: 0 };
  it("2D: มองตรง ทิศเหนือขึ้น ซูมอย่างน้อย 16 และคงซูมที่ผู้ใช้ซูมเข้า", () => {
    expect(camera2D([100.5, 13.75], 12, view)).toMatchObject({ zoom: MIN_ZOOM_2D, bearing: 0, pitch: 0 });
    expect(camera2D([100.5, 13.75], 18, view).zoom).toBe(18);
    expect(camera2D([100.5, 13.75], Number.NaN, view).zoom).toBe(MIN_ZOOM_2D);
  });
  it("3D: เอียง 62 ซูม 17 หันตามทิศ และผู้ใช้อยู่ช่วงล่างของจอ", () => {
    const c = camera3D([100.5, 13.75], 90, view);
    expect(c).toMatchObject({ zoom: ZOOM_3D, pitch: PITCH_3D, bearing: 90 });
    const userY = c.padding.top + (800 - c.padding.top - c.padding.bottom) / 2;
    near(userY / 800, 0.72, 0.01);
  });
  it("3D: หักพื้นที่ที่แผงล่างบัง ผู้ใช้ยังอยู่เหนือแผง", () => {
    const c = camera3D([100.5, 13.75], 0, { heightPx: 800, obscuredBottomPx: 300 });
    expect(c.padding.bottom).toBe(300);
    const userY = c.padding.top + (800 - c.padding.top - c.padding.bottom) / 2;
    expect(userY).toBeLessThan(500);
    near(userY / 500, 0.72, 0.01);
  });
  it("HUD ด้านบน: 2D จุดอยู่กลางพื้นที่ที่เหลือ 3D อยู่ 72% ของพื้นที่ที่เหลือ", () => {
    const v = { heightPx: 600, obscuredBottomPx: 0, obscuredTopPx: 200 };
    const c2 = camera2D([0, 0], 16, v);
    expect(c2.padding.top).toBe(200);
    const c3 = camera3D([0, 0], 0, v);
    const userY = c3.padding.top + (600 - c3.padding.top - c3.padding.bottom) / 2;
    near((userY - 200) / 400, 0.72, 0.01);
    // บังรวมไม่เกิน 80%
    expect(camera2D([0, 0], 16, { heightPx: 500, obscuredBottomPx: 250, obscuredTopPx: 400 }).padding).toMatchObject({ bottom: 250, top: 150 });
  });
  it("แผงบังได้ไม่เกินครึ่งแผนที่ และไม่ทราบทิศใช้ 0", () => {
    expect(camera3D([0, 0], null, { heightPx: 400, obscuredBottomPx: 390 })).toMatchObject({ bearing: 0, padding: { bottom: 200 } });
    expect(camera2D([0, 0], 16, { heightPx: 400, obscuredBottomPx: Number.NaN }).padding.bottom).toBe(0);
  });
});
describe("heading (pure)", () => {
  it("บนเส้นใช้ทิศถนน GPS สั่นไม่หมุน", () => {
    const s = nextHeading(INITIAL_HEADING, [100.5, 13.75], 90);
    expect(s.heading).toBe(90);
    expect(nextHeading(s, [100.50001, 13.75001], 90).heading).toBe(90);
  });
  it("นอกเส้น: ไม่ถึง 5 ม. คงทิศเดิม เกิน 5 ม. ใช้ทิศการเคลื่อนที่", () => {
    let s = nextHeading(INITIAL_HEADING, [100.5, 13.75], null);
    expect(s.heading).toBeNull();
    s = nextHeading(s, [100.50003, 13.75], null); // ~3 ม.
    expect(s.heading).toBeNull();
    s = nextHeading(s, [100.5, 13.7501], null); // ~11 ม. ขึ้นเหนือจากจุดอ้างอิง
    near(s.heading!, 0, 1);
  });
});
describe("route-progress (pure)", () => {
  const route = prepareRoute(LINE, 600, STEPS)!;
  it("ตรวจรูปแบบ steps ทิ้งรายการผิดรูป", () => {
    expect(parseSteps("x")).toEqual([]);
    expect(parseSteps([{ instructionTh: "a" }, { instructionTh: "", location: [1, 2] }, { instructionTh: "b", location: [1, 2] }])).toHaveLength(1);
    expect(route.steps.map((s) => s.maneuver)).toEqual(["left", "arrive"]);
  });
  it("HUD: คำสั่งถัดไป ระยะถึงจุดเลี้ยว และเวลาถึงตามสัดส่วนของแบบจำลอง", () => {
    const h = hudFor(route, 500, "fallback")!;
    expect(h.next_turn).toContain("เลี้ยวซ้าย");
    near(h.distance_m, 581, 3);
    near(h.eta_min, ((route.totalM - 500) / route.totalM) * 10, 0.01);
    expect(hudFor(route, 1500, "fallback")!.next_turn).toContain("ถึงปลายทาง");
  });
  it("ไม่มี steps ใช้ข้อความทั่วไปและระยะถึงปลายทาง ไม่มีเวลาแบบจำลองไม่แสดง HUD", () => {
    const bare = prepareRoute(LINE, 600, undefined)!;
    expect(hudFor(bare, 0, "ไปตามเส้นทาง")).toMatchObject({ next_turn: "ไปตามเส้นทาง" });
    near(hudFor(bare, 0, "x")!.distance_m, bare.totalM, 0.01);
    expect(hudFor(prepareRoute(LINE, 0, STEPS)!, 0, "x")).toBeNull();
    expect(prepareRoute([[1, 1]], 600, STEPS)).toBeNull();
  });
  it("อยู่บนเส้นเมื่อห่างไม่เกิน 50 ม.", () => {
    expect(progressOn(route, [100.505, 13.7502])!.onRoute).toBe(true);
    const off = progressOn(route, [100.505, 13.752])!;
    expect(off.onRoute).toBe(false);
    expect(off.roadBearing).toBeNull();
  });
  it("หลุดเส้น 3 จุดติดจึงขอใหม่ จุดไม่แม่นยำไม่นับ กลับเข้าเส้นรีเซ็ต", () => {
    let s = INITIAL_OFF_ROUTE;
    for (let i = 1; i < OFF_ROUTE_POINTS; i++) {
      const r = stepOffRoute(s, false, true, 0);
      expect(r.reroute).toBe(false);
      s = r.state;
    }
    expect(stepOffRoute(s, false, false, 0)).toEqual({ state: s, reroute: false });
    expect(stepOffRoute(s, true, true, 0).state.count).toBe(0);
    const r = stepOffRoute(s, false, true, 1000);
    expect(r).toEqual({ state: { count: 0, lastRerouteAt: 1000 }, reroute: true });
  });
  it("จำกัดความถี่: ไม่ขอใหม่ภายใน 60 วินาทีหลังครั้งก่อน", () => {
    let s: { count: number; lastRerouteAt: number | null } = { count: OFF_ROUTE_POINTS - 1, lastRerouteAt: 1000 };
    const early = stepOffRoute(s, false, true, 1000 + REROUTE_MIN_INTERVAL_MS - 1);
    expect(early.reroute).toBe(false);
    s = early.state;
    expect(stepOffRoute(s, false, true, 1000 + REROUTE_MIN_INTERVAL_MS).reroute).toBe(true);
  });
});
describe("reroute", () => {
  it("ปลายทาง = จุดสุดท้ายของเส้น ยกเลิกทริปเดิมแล้วขอใหม่", async () => {
    expect(destinationOf(navTrip())).toEqual([100.51, 13.76]);
    const client = { cancel: vi.fn().mockRejectedValue(new Error("expired")), createTrip: vi.fn().mockResolvedValue({ jobId: "j2" }) };
    await expect(rerouteTrip(navTrip(), [100.505, 13.752], client)).resolves.toEqual({ jobId: "j2" });
    expect(client.cancel).toHaveBeenCalledWith("t-nav");
    expect(client.createTrip).toHaveBeenCalledWith([100.505, 13.752], [100.51, 13.76]);
  });
});
describe("useNavigation", () => {
  const setup = (opts: Partial<Parameters<typeof useNavigation>[0]> = {}) => {
    const g = fakeGeo();
    const map = fakeNavMap();
    let t = 0;
    const client = { cancel: vi.fn().mockResolvedValue({}), createTrip: vi.fn().mockResolvedValue({ jobId: "j9" }) };
    const hook = renderHook(() =>
      useNavigation({ map: map as never, trip: navTrip(), policy: null, geolocation: g.geo, secure: true, client, now: () => t, ...opts }),
    );
    return { g, map, client, hook, tick: (ms: number) => (t += ms) };
  };
  it("ขอตำแหน่งเมื่อกดเริ่มเท่านั้น และหยุดได้", () => {
    const { g, hook } = setup();
    expect(g.geo.watchPosition).not.toHaveBeenCalled();
    act(() => hook.result.current.start());
    expect(g.geo.watchPosition).toHaveBeenCalledTimes(1);
    expect(hook.result.current.active).toBe(true);
    act(() => hook.result.current.stop());
    expect(g.geo.clearWatch).toHaveBeenCalled();
    expect(hook.result.current.active).toBe(false);
  });
  it("เลิกใช้แล้วหยุดติดตามและถอดตัวฟังของแผนที่", () => {
    const { g, map, hook } = setup();
    act(() => hook.result.current.start());
    expect(map.count()).toBe(3);
    hook.unmount();
    expect(g.geo.clearWatch).toHaveBeenCalled();
    expect(map.count()).toBe(0);
  });
  it("2D: กล้องตามผู้ใช้ ทิศเหนือขึ้น และ HUD บอกเลี้ยวถัดไป", () => {
    const { g, map, hook } = setup();
    act(() => hook.result.current.start());
    act(() => g.send([100.505, 13.7502]));
    expect(map.easeTo).toHaveBeenLastCalledWith(expect.objectContaining({ center: [100.505, 13.7502], bearing: 0, pitch: 0, zoom: 16 }));
    expect(hook.result.current.hud?.next_turn).toContain("เลี้ยวซ้าย");
    expect(hook.result.current.onRoute).toBe(true);
    near(hook.result.current.heading!, 90, 1);
  });
  it("3D: เอียงและหันตามทิศถนน", () => {
    const { g, map, hook } = setup();
    act(() => hook.result.current.start());
    act(() => hook.result.current.setMode("3d"));
    act(() => g.send([100.51, 13.755]));
    const cam = map.easeTo.mock.calls.at(-1)![0];
    expect(cam).toMatchObject({ pitch: PITCH_3D, zoom: ZOOM_3D });
    near(cam.bearing, 0, 1);
  });
  it("ผู้ใช้ลาก หมุน หรือเอียงแผนที่ = หยุดตาม จนกดกลับมาตาม", () => {
    const { g, map, hook } = setup();
    act(() => hook.result.current.start());
    act(() => g.send([100.505, 13.7502]));
    act(() => map.emit("dragstart", {}));
    expect(hook.result.current.following).toBe(true);
    act(() => map.emit("rotatestart", { originalEvent: {} }));
    expect(hook.result.current.following).toBe(false);
    const n = map.easeTo.mock.calls.length;
    act(() => g.send([100.506, 13.7502]));
    expect(map.easeTo).toHaveBeenCalledTimes(n);
    act(() => hook.result.current.resume());
    expect(map.easeTo.mock.calls.length).toBeGreaterThan(n);
  });
  it("หลุดเส้น 3 จุดติด: ยกเลิกทริปเดิม ขอใหม่ และส่งผลให้ผู้รับ", async () => {
    const onRerouted = vi.fn();
    const { g, client, hook } = setup({ onRerouted });
    act(() => hook.result.current.start());
    for (const lat of [13.752, 13.7521, 13.7522]) act(() => g.send([100.505, lat]));
    await waitFor(() => expect(onRerouted).toHaveBeenCalledWith({ jobId: "j9" }));
    expect(client.cancel).toHaveBeenCalledWith("t-nav");
    expect(client.createTrip).toHaveBeenCalledTimes(1);
    expect(client.createTrip).toHaveBeenCalledWith([100.505, 13.7522], [100.51, 13.76]);
  });
  it("จุดเดียวนับครั้งเดียวแม้หน้าจอส่งออบเจ็กต์ทริปใหม่ทุก render", async () => {
    const onRerouted = vi.fn();
    const { g, client, hook } = setup({ onRerouted });
    act(() => hook.result.current.start());
    for (const lat of [13.752, 13.7521]) act(() => g.send([100.505, lat]));
    hook.rerender();
    await act(async () => {});
    expect(client.cancel).not.toHaveBeenCalled();
  });
  it("ไม่มีผู้รับทริปใหม่ ไม่ยกเลิกทริปเดิม", async () => {
    const { g, client, hook } = setup();
    act(() => hook.result.current.start());
    for (const lat of [13.752, 13.7521, 13.7522]) act(() => g.send([100.505, lat]));
    await act(async () => {});
    expect(client.cancel).not.toHaveBeenCalled();
  });
  it("ตำแหน่งไม่แม่นยำหรือนอกพื้นที่: บอกผู้ใช้และไม่ขอเส้นใหม่", async () => {
    const onRerouted = vi.fn();
    const { g, client, hook } = setup({ onRerouted });
    act(() => hook.result.current.start());
    for (const lat of [13.752, 13.7521, 13.7522]) act(() => g.send([100.505, lat], 200));
    expect(hook.result.current.notices).toContain(NAV_TEXT.status.inaccurate);
    for (let i = 0; i < 3; i++) act(() => g.send([99.0, 13.75 + i / 1000]));
    expect(hook.result.current.notices).toContain(NAV_TEXT.status.outOfArea);
    await act(async () => {});
    expect(client.createTrip).not.toHaveBeenCalled();
  });
  it("ขอเส้นใหม่ไม่สำเร็จ บอกผู้ใช้และนำทางต่อ", async () => {
    const onRerouted = vi.fn();
    const { g, client, hook } = setup({ onRerouted });
    client.createTrip.mockRejectedValue(new Error("__TN_FIXTURE__"));
    act(() => hook.result.current.start());
    for (const lat of [13.752, 13.7521, 13.7522]) act(() => g.send([100.505, lat]));
    await waitFor(() => expect(hook.result.current.notices).toContain(NAV_TEXT.rerouteFailed));
    expect(hook.result.current.active).toBe(true);
    expect(JSON.stringify(hook.result.current.notices)).not.toContain("__TN_FIXTURE__");
  });
  it("ไม่ให้สิทธิ์ หยุดติดตามและบอกวิธีแก้ ไม่ใช่ HTTPS ไม่ขอตำแหน่ง", () => {
    const { g, hook } = setup();
    act(() => hook.result.current.start());
    act(() => g.fail(1));
    expect(hook.result.current.active).toBe(false);
    expect(hook.result.current.notices).toEqual([NAV_TEXT.status.denied]);
    const insecure = setup({ secure: false });
    act(() => insecure.hook.result.current.start());
    expect(insecure.g.geo.watchPosition).not.toHaveBeenCalled();
    expect(insecure.hook.result.current.notices).toEqual([NAV_TEXT.status.insecure]);
  });
  it("หมดเวลาหาตำแหน่ง ยังติดตามต่อ", () => {
    const { g, hook } = setup();
    act(() => hook.result.current.start());
    act(() => g.fail(3));
    expect(hook.result.current.active).toBe(true);
    expect(hook.result.current.notices).toEqual([NAV_TEXT.status.timeout]);
  });
});
describe("NavigationOverlay", () => {
  function Harness() {
    const g = (globalThis as unknown as { __g: ReturnType<typeof fakeGeo> }).__g;
    const nav = useNavigation({ map: null, trip: navTrip(), policy: null, geolocation: g.geo, secure: true });
    return (
      <>
        <button type="button" onClick={nav.start}>start</button>
        <NavigationOverlay nav={nav} statusLabel="SIMULATED" asOf="2026-11-30T05:00:00Z" />
      </>
    );
  }
  it("ยังไม่เริ่มไม่แสดงอะไร เริ่มแล้วมี HUD สลับ 2D/3D และจบการนำทางได้", async () => {
    const g = fakeGeo();
    (globalThis as unknown as { __g: typeof g }).__g = g;
    render(<Harness />);
    expect(screen.queryByTestId("nav-overlay")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "start" }));
    expect(screen.getByText(NAV_TEXT.starting)).toBeInTheDocument();
    act(() => g.send([100.505, 13.7502]));
    expect(screen.getByTestId("nav-next-turn")).toHaveTextContent("เลี้ยวซ้าย");
    expect(screen.getByText(NAV_TEXT.etaNote)).toBeInTheDocument();
    const b3 = screen.getByRole("button", { name: "3D" });
    await userEvent.click(b3);
    expect(b3).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "จบการนำทาง" }));
    expect(screen.queryByTestId("nav-overlay")).toBeNull();
    expect(g.geo.clearWatch).toHaveBeenCalled();
  });
});
