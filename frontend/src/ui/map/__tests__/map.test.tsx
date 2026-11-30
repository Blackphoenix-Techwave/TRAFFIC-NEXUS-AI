import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Camera, Incident } from "@/api/types";
import { seriousViolations } from "@/test/helpers";
import { MapControls } from "../map-controls";
import { CameraPin, IncidentPin } from "../map-pins";
import { Map } from "../map";
import { RoadLayer, type RoadCollection } from "../road-layer";

// jsdom ไม่มี WebGL: ใช้ react-map-gl จำลองที่เปิดเผย ref และพร็อพของชั้นข้อมูล
const mapSpies = vi.hoisted(() => ({
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  panBy: vi.fn(),
  failRender: { value: false },
}));

vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  const h = React.createElement;
  const MapMock = React.forwardRef<unknown, { children?: React.ReactNode }>(function MapMock(
    { children },
    ref,
  ) {
    React.useImperativeHandle(ref, () => ({
      zoomIn: mapSpies.zoomIn,
      zoomOut: mapSpies.zoomOut,
      panBy: mapSpies.panBy,
    }));
    if (mapSpies.failRender.value) throw new Error("webgl");
    return h("div", { "data-testid": "rgl-map" }, children);
  });
  return {
    default: MapMock,
    Marker: ({ children }: { children?: React.ReactNode }) =>
      h("div", { "data-testid": "rgl-marker" }, children),
    Source: ({ children }: { children?: React.ReactNode }) =>
      h("div", { "data-testid": "rgl-source" }, children),
    Layer: (p: { id: string; paint: unknown; filter?: unknown }) =>
      h("i", {
        "data-testid": `layer-${p.id}`,
        "data-paint": JSON.stringify(p.paint),
        "data-filter": JSON.stringify(p.filter ?? null),
      }),
  };
});

const AS_OF = "2026-01-01T03:00:00Z";

const LABEL = { statusLabel: "LIVE", asOf: AS_OF } as const;

function incident(over: Partial<Incident> = {}): Incident {
  return {
    as_of: AS_OF,
    description: "รถชน 2 คัน",
    incident_id: "itic:1",
    kind: "accident",
    location: { lat: 13.75, lng: 100.5 },
    severity: "high",
    source: "itic",
    status: "confirmed",
    status_label: "LIVE",
    warnings: [],
    ...over,
  };
}

function camera(over: Partial<Camera> = {}): Camera {
  return {
    as_of: AS_OF,
    camera_id: "cam-1",
    district: "วัฒนา",
    freshness: "live",
    location: { lat: 13.74, lng: 100.51 },
    name: "แยกอโศก",
    source: null,
    status_label: "LIVE",
    stream_url: "https://example.com/a.m3u8",
    ...over,
  };
}

const roads: RoadCollection = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [100.5, 13.7],
          [100.51, 13.71],
        ],
      },
      properties: { level: "heavy" },
    },
  ],
};

beforeEach(() => {
  mapSpies.zoomIn.mockClear();
  mapSpies.zoomOut.mockClear();
  mapSpies.panBy.mockClear();
  mapSpies.failRender.value = false;
});
afterEach(() => vi.restoreAllMocks());

describe("MapControls", () => {
  it("ปุ่มซูมเข้าและซูมออกเรียก onZoom ด้วย 1 และ -1", () => {
    const onZoom = vi.fn();
    render(<MapControls onZoom={onZoom} onPan={() => {}} onLocate={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "ซูมเข้า" }));
    fireEvent.click(screen.getByRole("button", { name: "ซูมออก" }));
    expect(onZoom.mock.calls).toEqual([[1], [-1]]);
  });

  it("ปุ่มเลื่อนทั้งสี่ทิศเรียก onPan ตามทิศ", () => {
    const onPan = vi.fn();
    render(<MapControls onZoom={() => {}} onPan={onPan} onLocate={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "เลื่อนแผนที่ขึ้น" }));
    fireEvent.click(screen.getByRole("button", { name: "เลื่อนแผนที่ลง" }));
    fireEvent.click(screen.getByRole("button", { name: "เลื่อนแผนที่ไปทางซ้าย" }));
    fireEvent.click(screen.getByRole("button", { name: "เลื่อนแผนที่ไปทางขวา" }));
    expect(onPan.mock.calls.map((c) => c[0])).toEqual(["up", "down", "left", "right"]);
  });

  it("ปุ่ม ◎ เรียก onLocate โดยไม่ส่งพิกัดใด ๆ", () => {
    const onLocate = vi.fn();
    render(<MapControls onZoom={() => {}} onPan={() => {}} onLocate={onLocate} />);
    fireEvent.click(screen.getByRole("button", { name: "กลับไปตำแหน่งของฉัน" }));
    expect(onLocate).toHaveBeenCalledTimes(1);
    expect(onLocate.mock.calls[0]).toEqual([]);
  });

  it("ทุกปุ่มมีชื่อ อยู่ในสองกลุ่มที่มีชื่อ และสูงอย่างน้อย 44px (size-11)", async () => {
    const { container } = render(
      <MapControls onZoom={() => {}} onPan={() => {}} onLocate={() => {}} />,
    );
    expect(screen.getByRole("group", { name: "ควบคุมแผนที่" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "เลื่อนแผนที่" })).toBeInTheDocument();
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(7);
    for (const b of buttons) expect(b.className).toContain("size-11");
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("IncidentPin และ CameraPin", () => {
  it("IncidentPin: aria-pressed ตาม selected และขอบประเมื่อรอยืนยัน", () => {
    const { rerender } = render(<IncidentPin kind="accident" label="อุบัติเหตุ ◆ รอยืนยัน" pending />);
    const pin = screen.getByRole("button", { name: "อุบัติเหตุ ◆ รอยืนยัน" });
    expect(pin).toHaveAttribute("aria-pressed", "false");
    expect(pin.className).toContain("border-dashed");
    rerender(<IncidentPin kind="accident" label="อุบัติเหตุ ◆ รอยืนยัน" selected />);
    expect(screen.getByRole("button", { name: "อุบัติเหตุ ◆ รอยืนยัน" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("CameraPin: ออฟไลน์ใช้พื้นสีติดขัด และกดแล้วเรียก onClick", () => {
    const onClick = vi.fn();
    render(<CameraPin label="กล้อง แยกอโศก" offline onClick={onClick} />);
    const pin = screen.getByRole("button", { name: "กล้อง แยกอโศก" });
    expect(pin.className).toContain("bg-jam");
    fireEvent.click(pin);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("หมุดผ่าน axe", async () => {
    const { container } = render(
      <div>
        <IncidentPin kind="flood" label="น้ำท่วมขัง ● ยืนยันแล้ว" />
        <CameraPin label="กล้อง แยกอโศก" />
      </div>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("RoadLayer", () => {
  it("เส้นถนนตาม DS: free 6, heavy 7 ประ [2,1], jam 10 และ casing", () => {
    render(<RoadLayer roads={roads} colors={{ free: "a", heavy: "b", jam: "c", casing: "d" }} />);
    const paint = (id: string) =>
      JSON.parse(screen.getByTestId(id).getAttribute("data-paint") ?? "{}");
    expect(paint("layer-tn-roads-free")["line-width"]).toBe(6);
    expect(paint("layer-tn-roads-heavy")["line-width"]).toBe(7);
    expect(paint("layer-tn-roads-heavy")["line-dasharray"]).toEqual([2, 1]);
    expect(paint("layer-tn-roads-jam")["line-width"]).toBe(10);
    expect(paint("layer-tn-roads-casing")["line-color"]).toBe("d");
    expect(paint("layer-tn-roads-jam")["line-color"]).toBe("c");
  });
});

describe("Map", () => {
  const view = { longitude: 100.5, latitude: 13.75, zoom: 13 };

  it("วาดหมุดเหตุการณ์และกล้องพร้อมชื่อที่บอกประเภทและสถานะ", () => {
    render(
      <Map
        mapStyle="x"
        initialViewState={view}
        {...LABEL}
        incidents={[
          incident(),
          incident({ incident_id: "u:2", kind: "flood", status: "suspected", description: "น้ำขัง" }),
        ]}
        cameras={[camera(), camera({ camera_id: "cam-2", name: "แยกตลาด", freshness: "stale" })]}
        roads={roads}
      />,
    );
    const region = screen.getByRole("region", { name: "แผนที่สภาพจราจรรอบตัวคุณ" });
    expect(
      within(region).getByRole("button", { name: "อุบัติเหตุ รถชน 2 คัน ● ยืนยันแล้ว" }),
    ).toBeInTheDocument();
    expect(
      within(region).getByRole("button", { name: "น้ำท่วมขัง น้ำขัง ◆ รอยืนยัน" }),
    ).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "กล้อง แยกอโศก" })).toBeInTheDocument();
    expect(screen.getByTestId("layer-tn-roads-jam")).toBeInTheDocument();
  });

  it("แสดงป้ายสถานะข้อมูลของชั้นข้อมูลจราจรหนึ่งป้าย (owner) ในแผงควบคุม", () => {
    const { container } = render(<Map mapStyle="x" initialViewState={view} {...LABEL} />);
    expect(container.querySelectorAll('[data-badge-scope="owner"]')).toHaveLength(1);
  });
  it("คลิกหมุดเรียก onSelectIncident และ onSelectCamera ด้วยรหัส", () => {
    const onSelectIncident = vi.fn();
    const onSelectCamera = vi.fn();
    render(
      <Map
        mapStyle="x"
        initialViewState={view}
        {...LABEL}
        incidents={[incident()]}
        cameras={[camera()]}
        onSelectIncident={onSelectIncident}
        onSelectCamera={onSelectCamera}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /อุบัติเหตุ/ }));
    fireEvent.click(screen.getByRole("button", { name: "กล้อง แยกอโศก" }));
    expect(onSelectIncident).toHaveBeenCalledWith("itic:1");
    expect(onSelectCamera).toHaveBeenCalledWith("cam-1");
  });

  it("ปุ่มซูมและเลื่อนสั่งงานแผนที่ผ่าน ref", () => {
    render(<Map mapStyle="x" initialViewState={view} {...LABEL} />);
    fireEvent.click(screen.getByRole("button", { name: "ซูมเข้า" }));
    fireEvent.click(screen.getByRole("button", { name: "ซูมออก" }));
    fireEvent.click(screen.getByRole("button", { name: "เลื่อนแผนที่ขึ้น" }));
    fireEvent.click(screen.getByRole("button", { name: "เลื่อนแผนที่ไปทางขวา" }));
    expect(mapSpies.zoomIn).toHaveBeenCalledTimes(1);
    expect(mapSpies.zoomOut).toHaveBeenCalledTimes(1);
    expect(mapSpies.panBy.mock.calls).toEqual([[[0, -100]], [[100, 0]]]);
  });

  it("จุดตำแหน่งของฉันเป็นภาพที่มีชื่อ และกด ◎ เรียก onLocate", () => {
    const onLocate = vi.fn();
    render(
      <Map
        mapStyle="x"
        initialViewState={view}
        {...LABEL}
        me={{ lat: 13.7, lng: 100.5 }}
        onLocate={onLocate}
      />,
    );
    expect(screen.getByRole("img", { name: "ตำแหน่งของฉัน" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "กลับไปตำแหน่งของฉัน" }));
    expect(onLocate).toHaveBeenCalledTimes(1);
  });

  it("แผนที่ล้ม: boundary แสดง E-UI-MAP-01 และ log เฉพาะ code กับ component", () => {
    mapSpies.failRender.value = true;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Map mapStyle="x" initialViewState={view} {...LABEL} />);
    expect(screen.getByRole("alert")).toHaveTextContent("E-UI-MAP-01");
    const coded = spy.mock.calls.filter(
      (c) => typeof c[0] === "object" && c[0] !== null && "code" in (c[0] as object),
    );
    expect(coded).toEqual([[{ code: "E-UI-MAP-01", component: "Map" }]]);
  });

  it("กด [ลองใหม่] หลังแก้ปัญหา แผนที่กลับมาแสดง", () => {
    mapSpies.failRender.value = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Map mapStyle="x" initialViewState={view} {...LABEL} />);
    mapSpies.failRender.value = false;
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(screen.getByTestId("rgl-map")).toBeInTheDocument();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <Map
        mapStyle="x"
        initialViewState={view}
        {...LABEL}
        incidents={[incident()]}
        cameras={[camera()]}
      />,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
