import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UserScreen } from "../user-screen";
import type { TripResultState } from "../use-trip-result";
import { makePolicy, makeTrip, mockFetch } from "./trip-fixtures";

// แผนที่จริงต้องใช้ WebGL: แทน MapPanel และชิ้นส่วนของ react-map-gl ด้วย div
vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  const h = React.createElement;
  const Box = ({ children }: { children?: React.ReactNode }) => h("div", null, children);
  return { Source: Box, Layer: () => null, Marker: Box, default: Box };
});
vi.mock("@/map/MapPanel", async () => {
  const React = await import("react");
  const h = React.createElement;
  // แผงล่างถูกวางในกรอบแผนที่ผ่าน prop sheet (FE8)
  // กรอบแผงต้องอยู่ใน document เพื่อให้ Portal ของแผงหาเจอ
  const sheetHost = document.createElement("div");
  document.body.appendChild(sheetHost);
  return {
    MapPanel: ({
      children,
      sheet,
    }: {
      children?: React.ReactNode;
      sheet?: (c: HTMLElement) => React.ReactNode;
    }) => h("div", null, h("div", { "data-testid": "map" }, children), sheet ? sheet(sheetHost) : null),
  };
});

// jsdom ไม่มี pointer capture ที่ vaul เรียกเมื่อกดในแผงล่าง
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}

const ITIC = {
  id: "itic-1",
  source: "itic",
  status: "pending_triage",
  kind: "accident",
  lonlat: [100.52, 13.73],
  textTh: "รถชน ถ.สีลม",
  observedAt: "2026-11-30T04:55:00Z",
  unconfirmed: false,
};

// vaul ไม่ส่ง modal={false} ต่อให้ Radix Dialog จึงตั้ง aria-hidden ให้ทุกอย่างนอกแผงล่าง (รวมหมุดและป้ายเส้น)
// แจ้ง FE แล้ว ระหว่างนี้หาปุ่มบนแผนที่ด้วย hidden: true เพื่อทดสอบการเชื่อมการเลือกเส้น
const H = { hidden: true } as const;

function Harness({ result }: { result: TripResultState }) {
  const [selectedId, setSelectedId] = useState<string | undefined>();
  return (
    <>
      <output data-testid="selected">{selectedId ?? ""}</output>
      <UserScreen
        desktop={false}
        view="user"
        onViewChange={() => {}}
        result={result}
        selection={{ selectedId, onSelect: setSelectedId }}
      />
    </>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("UserScreen: แผนที่กับทริปและเหตุ", () => {
  it("มีทริป: เส้นผู้สมัครขึ้นบนแผนที่ และการ์ดกับป้ายเส้นบนแผนที่ใช้การเลือกชุดเดียวกัน", async () => {
    mockFetch({ "GET /api/incidents": () => Response.json({ incidents: [] }) });
    const user = userEvent.setup();
    render(
      <Harness result={{ status: "ready", trip: makeTrip(), policy: makePolicy() }} />,
    );
    const map = screen.getByTestId("map");
    const badges = within(map).getAllByRole("button", { ...H, name: /^ดูเส้น/ });
    // RouteLayers วาดเส้นที่ระบบจัดไว้บนสุด ลำดับจึงไม่สำคัญ
    expect(badges.map((b) => b.getAttribute("data-route-badge")).sort()).toEqual(["r1", "r2"]);
    // เริ่มที่เส้นที่ระบบจัด
    expect(within(map).getByRole("button", { ...H, name: /^ดูเส้น r1/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // เลือกการ์ด r2 แล้วป้ายบนแผนที่เปลี่ยนตาม
    const radios = screen.getAllByRole("radio");
    await user.click(radios[1]);
    expect(screen.getByTestId("selected")).toHaveTextContent("r2");
    expect(within(map).getByRole("button", { ...H, name: /^ดูเส้น r2/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // กดป้ายบนแผนที่ แล้วการ์ดเปลี่ยนตาม
    await user.click(within(map).getByRole("button", { ...H, name: /^ดูเส้น r1/ }));
    expect(screen.getByTestId("selected")).toHaveTextContent("r1");
    expect(screen.getAllByRole("radio")[0]).toBeChecked();
  });

  it("ยังไม่มีทริป: ไม่มีเส้น มีลิงก์ไปขอเดินทาง", () => {
    mockFetch({ "GET /api/incidents": () => Response.json({ incidents: [] }) });
    render(<Harness result={{ status: "idle" }} />);
    expect(within(screen.getByTestId("map")).queryByRole("button", { ...H, name: /^ดูเส้น/ })).toBeNull();
    expect(screen.getByText("ยังไม่ได้ขอเดินทาง")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "จะไปไหน? ดูเวลาและเส้นทาง" })).toHaveAttribute(
      "href",
      "/route",
    );
  });

  it("หมุดเหตุจาก GET /incidents ขึ้นบนแผนที่ และบอกเมื่อฟีด iTIC ใช้ไม่ได้", async () => {
    mockFetch({
      "GET /api/incidents": () =>
        Response.json({ incidents: [ITIC], itic: { status: "unavailable", stale: false } }),
    });
    render(<Harness result={{ status: "idle" }} />);
    const map = screen.getByTestId("map");
    expect(await within(map).findByRole("button", { ...H, name: /รถชน ถ.สีลม/ })).toBeInTheDocument();
    expect(
      await screen.findByText("■ ฟีด iTIC ใช้ไม่ได้ตอนนี้ แสดงเฉพาะรายงานจากผู้ใช้"),
    ).toBeInTheDocument();
  });
});
