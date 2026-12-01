import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import maplibregl from "maplibre-gl";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Attribution } from "@/api/types";
import { ATTRIBUTION_TEXT } from "@/strings";
import { UI_STRINGS } from "@/ui/strings.th";

import { MapPanel } from "..";
import { COMPACT_ATTR_TEXT, LIMITS_TEXT, MAP_TEXT } from "../strings";
import { BLANK_MAP_STYLE, FALLBACK_STYLE, PRIMARY_STYLE, THAI_NAME } from "../styles";
import { fakeMaps, primaryStyle, theMap } from "./fake-map";
import {
  captureConsole,
  failWith,
  fakeGeolocation,
  FIXTURE_COORDS,
  installGeolocation,
  removeGeolocation,
} from "./fixtures";

vi.mock("react-map-gl/maplibre", async () => (await import("./fake-map")).rglModule());

const api = vi.hoisted(() => ({ catalogue: null as unknown }));
vi.mock("@/hooks/useAttribution", () => ({
  useAttribution: () => api.catalogue as Attribution[] | null,
}));

// จับไว้ตอนนำเข้า ก่อนที่ mock จะถูกล้างระหว่างเทสต์
const registered = vi.mocked(maplibregl.addProtocol).mock.calls.map(([name]) => name);

const panel = () => screen.getByTestId("map-panel");
const tiles = () => screen.getByTestId("attr-tiles");
const notice = () => screen.getByRole("status");
const retryButton = () => screen.queryByRole("button", { name: MAP_TEXT.retry });
const button = (name: string) => screen.getByRole("button", { name });
const locateButton = () => button(UI_STRINGS.map.locate);
/** error ที่ไม่ใช่ไทล์ก่อนโหลดเสร็จ = แหล่งปัจจุบันล้ม */
const failSource = () => theMap().emit("onError", { error: { name: "Error" } });

let consoleCalls: () => unknown[][];

// ปุ่มควบคุมแผนที่แสดงเฉพาะ desktop: เทสต์ส่วนใหญ่จำลองจอ desktop ส่วนเทสต์มือถือสลับเอง
let desktopScreen = true;
const realMatchMedia = window.matchMedia;
beforeEach(() => {
  fakeMaps.length = 0;
  api.catalogue = null;
  consoleCalls = captureConsole();
  desktopScreen = true;
  window.matchMedia = ((query: string) => ({
    ...realMatchMedia(query),
    matches: query.includes("min-width: 1024px") ? desktopScreen : false,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as typeof window.matchMedia;
});

afterEach(() => {
  vi.useRealTimers();
  window.matchMedia = realMatchMedia;
  removeGeolocation();
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

function expectAttribution(tilesText: string) {
  const bar = screen.getByTestId("attribution-bar");
  expect(within(bar).getByTestId("attr-osm")).toHaveTextContent(ATTRIBUTION_TEXT.osm);
  expect(within(bar).getByTestId("attr-itic")).toHaveTextContent(ATTRIBUTION_TEXT.itic);
  expect(within(bar).getByTestId("attr-open-meteo")).toHaveTextContent(MAP_TEXT.openMeteo);
  // ข้อจำกัดของข้อมูลแสดงตลอดคู่กับ attribution
  const limits = screen.getByTestId("map-limits");
  for (const text of LIMITS_TEXT.items) expect(limits).toHaveTextContent(text);
  expect(within(bar).getAllByTestId("attr-tiles")).toHaveLength(1);
  expect(tiles().textContent).toBe(tilesText);
}

describe("MapPanel: แผนที่และพื้นหลัง", () => {
  it("ตั้งค่าแผนที่: style หลัก ไม่ diff ปิด attribution ในตัว ใช้ตัวกรองโฮสต์", () => {
    render(<MapPanel className="__TN_FIXTURE__" />);
    const { props } = theMap();
    expect(props).toMatchObject({
      mapStyle: PRIMARY_STYLE,
      styleDiffing: false,
      attributionControl: false,
      mapLib: maplibregl,
      initialViewState: { longitude: 100.5347, latitude: 13.7563, zoom: 12 },
    });
    const transform = props.transformRequest as (u: string) => { url: string };
    expect(transform("https://evil.example/x").url).toBe("tn-blocked://rejected");
    expect(transform(PRIMARY_STYLE).url).toBe(PRIMARY_STYLE);
    expect(registered).toContain("tn-blocked");
    expect(panel()).toHaveClass("__TN_FIXTURE__");
    expect(screen.getByRole("region", { name: UI_STRINGS.map.region })).toBeInTheDocument();
  });

  it("loadingPrimary แล้ว primary: attribution ของแหล่งหลัก ป้ายชื่อไทย ไม่มีปุ่มลองใหม่", () => {
    render(<MapPanel />);
    expect(panel()).toHaveAttribute("data-basemap", "loadingPrimary");
    expect(notice()).toHaveTextContent(MAP_TEXT.basemap.loadingPrimary);
    expectAttribution(MAP_TEXT.tiles.primary);
    expect(retryButton()).not.toBeInTheDocument();

    theMap().finish();

    expect(panel()).toHaveAttribute("data-basemap", "primary");
    expect(notice()).toBeEmptyDOMElement();
    expectAttribution(MAP_TEXT.tiles.primary);
    expect(retryButton()).not.toBeInTheDocument();
    expect(theMap().setLayoutProperty).toHaveBeenCalledWith("place", "text-field", THAI_NAME);
    expect(theMap().setLayoutProperty).toHaveBeenCalledTimes(2);
  });

  it.each(["onLoad", "onIdle", "onRender"])("%s นับว่าโหลดเสร็จเมื่อ style ครบ", (event) => {
    render(<MapPanel />);
    theMap().install();
    theMap().emit(event);
    expect(panel()).toHaveAttribute("data-basemap", "loadingPrimary");
    theMap().loaded = true;
    theMap().emit(event);
    expect(panel()).toHaveAttribute("data-basemap", "primary");
  });

  it("fallback แล้ว blank บนแผนที่ตัวเดิม: style, ข้อความ และ attribution ตรง", () => {
    render(<MapPanel />);
    const map = theMap();
    failSource();
    expect(panel()).toHaveAttribute("data-basemap", "fallback");
    expect(notice()).toHaveTextContent(MAP_TEXT.basemap.fallback);
    expect(map.props.mapStyle).toBe(FALLBACK_STYLE);
    expectAttribution(MAP_TEXT.tiles.fallback);
    expect(retryButton()).toBeInTheDocument();

    map.finish();
    expect(panel()).toHaveAttribute("data-basemap", "fallback");
    for (let i = 0; i < 5; i++) {
      map.emit("onError", { tile: {}, source: FALLBACK_STYLE.sources.osm });
    }

    expect(panel()).toHaveAttribute("data-basemap", "blank");
    expect(notice()).toHaveTextContent(MAP_TEXT.basemap.blank);
    expect(map.props.mapStyle).toBe(BLANK_MAP_STYLE);
    expectAttribution(MAP_TEXT.tiles.none);
    expect(retryButton()).toBeInTheDocument();
    expect(fakeMaps).toEqual([map]);
  });

  it("หมดเวลา 20 วินาทีสองรอบ ถอยถึง blank", () => {
    vi.useFakeTimers();
    render(<MapPanel />);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(panel()).toHaveAttribute("data-basemap", "fallback");
    act(() => void vi.advanceTimersByTime(20_000));
    expect(panel()).toHaveAttribute("data-basemap", "blank");
    expect(fakeMaps).toHaveLength(1);
  });

  it("style หลักที่ยังค้างหลังสลับ ไม่ทำให้ถือว่าแหล่งสำรองโหลดเสร็จ", () => {
    vi.useFakeTimers();
    render(<MapPanel />);
    failSource(); // ยังไม่มี style ติดตั้ง = style หลักล้ม
    // style หลักมาติดตั้งช้าหลังสลับแล้ว และโหลดครบ
    theMap().installed = primaryStyle();
    theMap().loaded = true;
    theMap().emit("onRender");
    expect(panel()).toHaveAttribute("data-basemap", "fallback");
    act(() => void vi.advanceTimersByTime(20_000));
    expect(panel()).toHaveAttribute("data-basemap", "blank");
  });

  it("ไทล์พลาดอย่างเดียว: load ไม่ถูกรับ จนมีไทล์ของแหล่งหลักสำเร็จ", () => {
    render(<MapPanel />);
    const source = { type: "vector", url: "https://tiles.openfreemap.org/planet" };
    theMap().emit("onError", { source, tile: {} });
    theMap().finish();
    expect(panel()).toHaveAttribute("data-basemap", "loadingPrimary");
    theMap().emit("onData", { dataType: "source", tile: { state: "loaded" }, source });
    theMap().emit("onRender");
    expect(panel()).toHaveAttribute("data-basemap", "primary");
  });

  it("error ไม่มีแหล่งหลัง style หลักติดตั้ง (เช่น ชั้นผู้เรียกไม่ผ่านการตรวจ) ไม่เปลี่ยนพื้นหลัง", () => {
    render(<MapPanel />);
    theMap().install();
    failSource();
    expect(panel()).toHaveAttribute("data-basemap", "loadingPrimary");
    theMap().loaded = true;
    theMap().emit("onIdle");
    expect(panel()).toHaveAttribute("data-basemap", "primary");
  });

  it("error ของชั้นผู้เรียกไม่เปลี่ยนพื้นหลัง", () => {
    render(<MapPanel />);
    const source = { type: "geojson" };
    theMap().emit("onError", { source });
    for (let i = 0; i < 6; i++) theMap().emit("onError", { source, tile: {} });
    expect(panel()).toHaveAttribute("data-basemap", "loadingPrimary");
  });

  it.each(["fallback", "blank"])("ปุ่มลองใหม่จาก %s ใช้แผนที่ตัวเดิมกับแหล่งหลัก", async (state) => {
    const user = userEvent.setup();
    render(<MapPanel />);
    const map = theMap();
    failSource();
    if (state === "blank") failSource();
    expect(panel()).toHaveAttribute("data-basemap", state);
    map.finish();

    await user.click(retryButton()!);

    expect(panel()).toHaveAttribute("data-basemap", "loadingPrimary");
    expectAttribution(MAP_TEXT.tiles.primary);
    expect(retryButton()).not.toBeInTheDocument();
    expect(map.props.mapStyle).toBe(PRIMARY_STYLE);
    expect(fakeMaps).toEqual([map]);
    map.finish();
    expect(panel()).toHaveAttribute("data-basemap", "primary");
  });

  it("รายการ attribution จาก API ต่อท้ายของแผนที่", () => {
    api.catalogue = [
      {
        source: "itic",
        text: "__TN_FIXTURE__ iTIC",
        licence: "x",
        url: null,
        required_display: true,
      },
    ] satisfies Attribution[];
    render(<MapPanel />);
    expect(screen.getByTestId("attr-itic")).toHaveTextContent("__TN_FIXTURE__ iTIC");
    expect(screen.getByTestId("attr-osm")).toHaveTextContent(ATTRIBUTION_TEXT.osm);
    expect(tiles().textContent).toBe(MAP_TEXT.tiles.primary);
  });

  it("แผงที่ส่งผ่าน sheet อยู่ในกรอบแผนที่ ไม่อยู่ในแถบ attribution หรือข้อจำกัด", () => {
    const sheet = vi.fn((container: HTMLElement) => (
      <p data-testid="sheet-probe" data-container-role={container.getAttribute("role")}>
        แผง
      </p>
    ));
    render(<MapPanel sheet={sheet} />);
    const region = screen.getByRole("region", { name: UI_STRINGS.map.region });
    expect(sheet).toHaveBeenCalledWith(region);
    expect(within(region).getByTestId("sheet-probe")).toHaveAttribute("data-container-role", "region");
    expect(region).toHaveClass("overflow-clip");
    expect(within(screen.getByTestId("attribution-bar")).queryByTestId("sheet-probe")).toBeNull();
    expect(within(screen.getByTestId("map-limits")).queryByTestId("sheet-probe")).toBeNull();
  });
  it("overlay ลอยบนขอบบนของกรอบแผนที่ และกดได้", () => {
    render(<MapPanel overlay={<button type="button">hud</button>} />);
    const region = screen.getByRole("region", { name: UI_STRINGS.map.region });
    const box = within(region).getByTestId("map-overlay");
    expect(box).toHaveClass("pointer-events-auto");
    expect(within(box).getByRole("button", { name: "hud" })).toBeInTheDocument();
  });
  it("มือถือเหลือปุ่มตำแหน่งของฉันปุ่มเดียว ไม่มีปุ่มซูมและเลื่อน", () => {
    desktopScreen = false;
    render(<MapPanel />);
    expect(screen.queryByRole("button", { name: UI_STRINGS.map.zoomIn })).toBeNull();
    expect(screen.queryByRole("button", { name: UI_STRINGS.map.panUp })).toBeNull();
    expect(screen.getByRole("button", { name: UI_STRINGS.map.locate })).toBeInTheDocument();
  });
  it("มือถือ: attribution ย่อในกรอบแผนที่ เห็นทุกแหล่งและข้อจำกัดหลักตลอด ไม่มีแถบใต้แผนที่", async () => {
    desktopScreen = false;
    render(<MapPanel />);
    const region = screen.getByRole("region", { name: UI_STRINGS.map.region });
    const compact = within(region).getByTestId("compact-attribution");
    for (const name of ["© OpenStreetMap", "iTIC", "Open-Meteo", "OpenFreeMap"]) expect(compact).toHaveTextContent(name);
    expect(compact).toHaveTextContent(COMPACT_ATTR_TEXT.limitShort);
    // ไม่มีแถบใต้แผนที่จนกว่าจะเปิด ⓘ
    expect(screen.queryByTestId("attribution-bar")).toBeNull();
    const info = within(compact).getByRole("button", { name: COMPACT_ATTR_TEXT.open });
    expect(info).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(info);
    expect(within(compact).getByTestId("attr-osm")).toHaveTextContent(ATTRIBUTION_TEXT.osm);
    expect(within(compact).getByTestId("attr-itic")).toHaveTextContent(ATTRIBUTION_TEXT.itic);
    for (const t of LIMITS_TEXT.items) expect(within(compact).getByTestId("map-limits")).toHaveTextContent(t);
    expect(within(compact).getByRole("button", { name: COMPACT_ATTR_TEXT.close })).toHaveAttribute("aria-expanded", "true");
  });
  it("desktop: ไม่มี attribution ย่อ ใช้แถบใต้แผนที่", () => {
    render(<MapPanel />);
    expect(screen.queryByTestId("compact-attribution")).toBeNull();
    expect(screen.getByTestId("attribution-bar")).toBeInTheDocument();
  });
  it("มือถือ: กดตำแหน่งของฉันแล้วเลื่อนกล้องและส่งจุด [lon, lat] ให้ onLocated ไม่ log", async () => {
    desktopScreen = false;
    installGeolocation(fakeGeolocation());
    const onLocated = vi.fn();
    render(<MapPanel onLocated={onLocated} />);
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: UI_STRINGS.map.locate }));
    expect(onLocated).toHaveBeenCalledWith([FIXTURE_COORDS.longitude, FIXTURE_COORDS.latitude]);
    expect(theMap().easeTo).toHaveBeenCalled();
    expect(consoleCalls().join(" ")).not.toContain(String(FIXTURE_COORDS.latitude));
  });
  it("hideControls ซ่อนปุ่มตำแหน่งบนมือถือด้วย", () => {
    desktopScreen = false;
    render(<MapPanel hideControls />);
    expect(screen.queryByRole("button", { name: UI_STRINGS.map.locate })).toBeNull();
  });
  it("hideControls ซ่อนปุ่มซูมและเลื่อน ไม่ส่งก็แสดงตามปกติ", () => {
    const { rerender } = render(<MapPanel hideControls />);
    expect(screen.queryByRole("button", { name: UI_STRINGS.map.zoomIn })).toBeNull();
    rerender(<MapPanel />);
    expect(screen.getByRole("button", { name: UI_STRINGS.map.zoomIn })).toBeInTheDocument();
  });
  it("ไม่ส่ง sheet ก็แสดงแผนที่ตามปกติ และข้อจำกัดอยู่ใต้ attribution", () => {
    render(<MapPanel />);
    const bar = screen.getByTestId("attribution-bar");
    const limits = screen.getByTestId("map-limits");
    expect(bar.compareDocumentPosition(limits) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("ปุ่มซูมและเลื่อนสั่งแผนที่", async () => {
    const user = userEvent.setup();
    render(<MapPanel />);
    await user.click(button(UI_STRINGS.map.zoomIn));
    await user.click(button(UI_STRINGS.map.zoomOut));
    await user.click(button(UI_STRINGS.map.panUp));
    await user.click(button(UI_STRINGS.map.panRight));
    expect(theMap().zoomIn).toHaveBeenCalledTimes(1);
    expect(theMap().zoomOut).toHaveBeenCalledTimes(1);
    expect(theMap().panBy.mock.calls).toEqual([[[0, -100]], [[100, 0]]]);
  });

  it("ข้อความ error ของแผนที่ (มี URL) ไม่ออก console", () => {
    render(<MapPanel />);
    theMap().emit("onError", { error: { message: "https://tiles.invalid/1?lat=13.7" } });
    expect(JSON.stringify(consoleCalls())).not.toMatch(/tiles\.invalid|13\.7/);
  });
});

describe("MapPanel: children และ onHandle", () => {
  it("children อยู่ในแผนที่ และยังอยู่หลังสลับพื้นหลัง", () => {
    render(
      <MapPanel>
        <span data-testid="caller-layer">__TN_FIXTURE__</span>
      </MapPanel>,
    );
    const map = screen.getByTestId("rgl-map");
    const child = screen.getByTestId("caller-layer");
    expect(map).toContainElement(child);
    failSource();
    failSource();
    expect(screen.getByTestId("caller-layer")).toBe(child);
  });

  it("เรียกครั้งเดียวด้วยแผนที่ ไม่ซ้ำเมื่อ render ใหม่ และได้ null ตอนถอด", () => {
    const first = vi.fn();
    const second = vi.fn();
    const third = vi.fn();
    const view = render(<MapPanel onHandle={first} />);
    expect(first.mock.calls).toEqual([[theMap()]]);

    failSource();
    view.rerender(<MapPanel onHandle={second} />);
    view.rerender(<MapPanel onHandle={third} />);
    failSource();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    expect(third).not.toHaveBeenCalled();

    view.unmount();
    expect(third.mock.calls).toEqual([[null]]);
  });

  it("ฟังก์ชันใหม่ทุก render ไม่ทำให้เรียกวน", () => {
    const calls = vi.fn();
    function Host() {
      return <MapPanel onHandle={(map) => calls(map)} />;
    }
    render(<Host />);
    failSource();
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("StrictMode: ค่าสุดท้ายที่ได้คือแผนที่", () => {
    const onHandle = vi.fn();
    render(
      <StrictMode>
        <MapPanel onHandle={onHandle} />
      </StrictMode>,
    );
    expect(onHandle.mock.lastCall?.[0]).toBe(theMap());
  });

  it("ชั้นของผู้เรียกพัง: attribution และแผงยังอยู่ ผู้เรียกได้ null", () => {
    vi.useFakeTimers();
    const onHandle = vi.fn();
    function Broken({ fail }: { fail: boolean }) {
      if (fail) throw new Error("__TN_FIXTURE__ layer");
      return null;
    }
    const view = render(
      <MapPanel onHandle={onHandle}>
        <Broken fail={false} />
      </MapPanel>,
    );
    view.rerender(
      <MapPanel onHandle={onHandle}>
        <Broken fail />
      </MapPanel>,
    );
    expect(screen.queryByTestId("rgl-map")).not.toBeInTheDocument();
    expect(screen.getByTestId("attribution-bar")).toBeInTheDocument();
    expect(panel()).toBeInTheDocument();
    expect(onHandle.mock.lastCall).toEqual([null]);
  });
});

describe("MapPanel: ตำแหน่งของฉัน", () => {
  it("เปิดหน้า โหลดแผนที่ และสลับแหล่งโดยไม่เรียกตำแหน่ง", () => {
    const geo = fakeGeolocation();
    installGeolocation(geo);
    render(<MapPanel />);
    theMap().finish();
    failSource();
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect(screen.queryByTestId("map-me")).not.toBeInTheDocument();
  });

  it("กดแล้วสำเร็จ: วาดจุด เลื่อนกล้อง ไม่เขียน storage ไม่ log", async () => {
    const user = userEvent.setup();
    const geo = fakeGeolocation();
    installGeolocation(geo);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<MapPanel />);
    theMap().finish();

    await user.click(locateButton());

    expect(geo.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("map-me")).toBeInTheDocument();
    expect(theMap().easeTo).toHaveBeenCalledWith({
      center: [FIXTURE_COORDS.longitude, FIXTURE_COORDS.latitude],
      zoom: 15,
    });
    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    expect(consoleCalls()).toEqual([]);
  });

  it("ซูมใกล้กว่า 15 อยู่แล้ว ไม่ซูมออก", async () => {
    const user = userEvent.setup();
    installGeolocation(fakeGeolocation());
    render(<MapPanel />);
    theMap().zoom = 17;
    await user.click(locateButton());
    expect(theMap().easeTo).toHaveBeenCalledWith(expect.objectContaining({ zoom: 17 }));
  });

  it("ระหว่างหาตำแหน่งแสดงข้อความ", async () => {
    const user = userEvent.setup();
    installGeolocation(fakeGeolocation(() => {}));
    render(<MapPanel />);
    await user.click(locateButton());
    expect(notice()).toHaveTextContent(MAP_TEXT.location.locating);
  });

  it.each([
    [1, "denied"],
    [2, "unavailable"],
    [3, "timeout"],
  ] as const)("รหัส %s: แสดงข้อความ %s ไม่เลื่อนกล้อง ไม่เขียน storage", async (code, reason) => {
    const user = userEvent.setup();
    installGeolocation(fakeGeolocation(failWith(code)));
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    render(<MapPanel />);
    theMap().finish();
    await user.click(locateButton());
    expect(notice()).toHaveTextContent(MAP_TEXT.location[reason]);
    expect(screen.queryByTestId("map-me")).not.toBeInTheDocument();
    expect(theMap().easeTo).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(consoleCalls()).toEqual([
      [{ event: "location.error", code: `E-UI-LOC-${reason.toUpperCase()}` }],
    ]);
  });

  it("เบราว์เซอร์ไม่รองรับ: ข้อความอยู่คู่กับข้อความพื้นหลัง", async () => {
    const user = userEvent.setup();
    installGeolocation(undefined);
    render(<MapPanel />);
    failSource();
    await user.click(locateButton());
    expect(notice()).toHaveTextContent(MAP_TEXT.location.unsupported);
    expect(notice()).toHaveTextContent(MAP_TEXT.basemap.fallback);
  });
});
