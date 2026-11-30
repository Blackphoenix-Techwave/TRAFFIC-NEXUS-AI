import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fitToCandidates, RouteLayers, RouteOptionsPanel, routeBadgeText, useRouteSelection } from "..";
import { boundsOf, labelPoint } from "../routes/geometry";
import { distanceKm, etaMinutes, shownShare } from "../routes/format";
import { casingPaint, emphasisOf, isZeroShare, linePaint } from "../routes/route-style";
import { ROUTE_TEXT } from "../strings";
import { candidate, FIXTURE_CANDIDATES } from "./route-fixtures";
// Layer ปลอมที่เปิดพร็อพให้เทสต์อ่านได้
vi.mock("react-map-gl/maplibre", async () => {
  const React = await import("react");
  const h = React.createElement;
  return {
    Source: ({ id, children }: { id: string; children?: React.ReactNode }) =>
      h("div", { "data-testid": `source-${id}` }, children),
    Layer: ({ id, paint }: { id: string; paint: Record<string, unknown> }) =>
      h("i", { "data-testid": `layer-${id}`, "data-paint": JSON.stringify(paint) }),
    Marker: ({ children }: { children?: React.ReactNode }) => h("div", null, children),
  };
});
const [r1, r2, r3, r4] = FIXTURE_CANDIDATES;
describe("format", () => {
  it("เวลาเป็นช่วงจากเวลาปกติถึงเวลาประมาณ", () => {
    expect(etaMinutes(r1)).toEqual({ min: 20, max: 24 });
  });
  it("ไม่มีค่าประมาณใช้เวลาปกติทั้งสองด้าน ไม่แต่งช่วง", () => {
    expect(etaMinutes(candidate("r1", { estimatedS: undefined }))).toEqual({ min: 20, max: 20 });
  });
  it("ระยะกิโลเมตรทศนิยมหนึ่งตำแหน่ง", () => {
    expect(distanceKm(candidate("r1", { distanceM: 12349 }))).toBe(12.3);
  });
  it("สัดส่วนที่แสดงใช้ค่าที่จัดจริงก่อน", () => {
    expect(shownShare(r2)).toBe(40);
    expect(shownShare(candidate("r1", { appliedShare: undefined, share: 30 }))).toBe(30);
    expect(shownShare(candidate("r1", { appliedShare: undefined, share: undefined }))).toBeUndefined();
  });
});
describe("geometry", () => {
  it("กรอบครอบทุกเส้น", () => {
    const [[w, s], [e, n]] = boundsOf([r1, r4]) ?? [[0, 0], [0, 0]];
    expect([w, s, n]).toEqual([100.51, 13.7, 13.75]);
    expect(e).toBeCloseTo(100.58, 6);
  });
  it("ไม่มีจุดคือ null และไม่ปรับมุมมอง", () => {
    const map = { fitBounds: vi.fn() };
    expect(boundsOf([])).toBeNull();
    fitToCandidates(map, []);
    expect(map.fitBounds).not.toHaveBeenCalled();
  });
  it("ปรับมุมมองให้เห็นทุกเส้น", () => {
    const map = { fitBounds: vi.fn() };
    fitToCandidates(map, [r1]);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const [[w, s], [e, n]] = map.fitBounds.mock.calls[0][0];
    expect([w, s, n]).toEqual([100.51, 13.7, 13.75]);
    expect(e).toBeCloseTo(100.55, 6);
  });
  it("ป้ายอยู่กลางเส้น", () => {
    expect(labelPoint(r1.geometry.coordinates)).toEqual(r1.geometry.coordinates[1]);
    expect(labelPoint([])).toBeNull();
  });
});
describe("route-style", () => {
  it("เส้นที่ระบบจัดเด่นกว่าเส้นที่เลือกและเส้นอื่น", () => {
    expect(emphasisOf("r1", "r1", "r2")).toBe("assigned");
    expect(emphasisOf("r2", "r1", "r2")).toBe("selected");
    expect(emphasisOf("r3", "r1", "r2")).toBe("other");
    expect(linePaint(r1, "assigned")["line-width"]).toBeGreaterThan(
      linePaint(r3, "other")["line-width"],
    );
    expect(linePaint(r3, "other")["line-opacity"]).toBeLessThan(1);
    expect(casingPaint("other")["line-width"]).toBeGreaterThan(linePaint(r3, "other")["line-width"]);
  });
  it("สัดส่วน 0 เป็นเส้นประ", () => {
    expect(isZeroShare(r4)).toBe(true);
    expect(linePaint(r4, "other")).toHaveProperty("line-dasharray");
    expect(linePaint(r1, "assigned")).not.toHaveProperty("line-dasharray");
  });
  it("ไม่มีสัดส่วน (AI ใช้ไม่ได้) ไม่ใช่เส้นประ", () => {
    const c = candidate("r1", { share: undefined, appliedShare: undefined });
    expect(isZeroShare(c)).toBe(false);
  });
});
describe("RouteLayers", () => {
  const draw = (distributed = true, onSelect = vi.fn()) =>
    render(
      <RouteLayers
        candidates={FIXTURE_CANDIDATES}
        assignedId="r1"
        selectedId="r2"
        distributed={distributed}
        onSelect={onSelect}
      />,
    );
  it("วาดทุกเส้นเป็น source ของตัวเอง", () => {
    draw();
    for (const id of ["r1", "r2", "r3", "r4"]) {
      expect(screen.getByTestId(`source-route-${id}`)).toBeInTheDocument();
    }
  });
  it("ป้ายบอกรหัสและสัดส่วนที่จัดจริง", () => {
    draw();
    expect(screen.getByRole("button", { name: "ดูเส้น r1 50%" })).toHaveTextContent("r1 50%");
    expect(screen.getByRole("button", { name: "ดูเส้น r2 40%" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "ดูเส้น r4 0%" })).toBeInTheDocument();
  });
  it("AI ใช้ไม่ได้: ป้ายมีแต่รหัส ไม่แสดงสัดส่วน", () => {
    draw(false);
    expect(screen.getByRole("button", { name: "ดูเส้น r1" })).toHaveTextContent(/^r1$/);
    expect(routeBadgeText(r1, false)).toBe("r1");
  });
  it("เส้นสัดส่วน 0 เป็นเส้นประบนแผนที่", () => {
    draw();
    const paint = (id: string) =>
      JSON.parse(screen.getByTestId(`layer-route-${id}-line`).dataset.paint ?? "{}");
    expect(paint("r4")["line-dasharray"]).toEqual([2, 2]);
    expect(paint("r1")["line-dasharray"]).toBeUndefined();
  });
  it("กดป้ายเพื่อเลือกดูเส้น", async () => {
    const onSelect = vi.fn();
    draw(true, onSelect);
    await userEvent.click(screen.getByRole("button", { name: "ดูเส้น r3 10%" }));
    expect(onSelect).toHaveBeenCalledWith("r3");
  });
  it("ไม่มีเส้นไม่วาดอะไร", () => {
    const { container } = render(<RouteLayers candidates={[]} distributed />);
    expect(container).toBeEmptyDOMElement();
  });
});
function Harness({ distributed = true }: { distributed?: boolean }) {
  const { selectedId, select } = useRouteSelection(FIXTURE_CANDIDATES, "r1");
  const [assigned] = useState("r1");
  return (
    <>
      <output data-testid="selected">{selectedId}</output>
      <output data-testid="assigned">{assigned}</output>
      <RouteOptionsPanel
        candidates={FIXTURE_CANDIDATES}
        assignedId={assigned}
        selectedId={selectedId}
        distributed={distributed}
        statusLabel="SIMULATED"
        asOf="2026-11-30T04:00:00Z"
        onSelect={select}
      />
    </>
  );
}
describe("RouteOptionsPanel", () => {
  it("แสดงการ์ดทุกเส้นพร้อมสัดส่วนและระบุว่าประมาณจากแบบจำลอง", () => {
    render(<Harness />);
    const card = screen.getByTestId("route-card-r2");
    expect(card).toHaveTextContent("สัดส่วน 30% (จัดจริง 40%)");
    expect(card).toHaveTextContent("20–25");
    expect(card).toHaveTextContent(ROUTE_TEXT.modelNote);
    expect(card).toHaveTextContent("นาที (ช่วงคาดการณ์)");
    expect(within(card).getByTestId("status-badge")).toHaveAttribute("data-status", "SIMULATED");
  });
  it("เส้นสัดส่วน 0 บอกว่าไม่ได้รับการจัด", () => {
    render(<Harness />);
    expect(screen.getByTestId("route-card-r4")).toHaveTextContent(ROUTE_TEXT.zeroShare);
  });
  it("เส้นที่ระบบจัดมีป้ายกำกับ", () => {
    render(<Harness />);
    expect(screen.getByTestId("route-card-r1")).toHaveTextContent(ROUTE_TEXT.assignedBadge);
    expect(screen.getByTestId("route-card-r2")).not.toHaveTextContent(ROUTE_TEXT.assignedBadge);
  });
  it("เลือกดูเส้นอื่นแล้วเส้นที่ระบบจัดไม่เปลี่ยน", async () => {
    render(<Harness />);
    expect(screen.getByTestId("selected")).toHaveTextContent("r1");
    await userEvent.click(screen.getAllByRole("radio")[2]);
    expect(screen.getByTestId("selected")).toHaveTextContent("r3");
    expect(screen.getByTestId("assigned")).toHaveTextContent("r1");
    expect(screen.getByTestId("route-card-r1")).toHaveTextContent(ROUTE_TEXT.assignedBadge);
  });
  it("AI ใช้ไม่ได้: บอกผู้ใช้และไม่แสดงสัดส่วน", () => {
    render(<Harness distributed={false} />);
    expect(screen.getByText(ROUTE_TEXT.notDistributed)).toBeInTheDocument();
    expect(screen.getByTestId("route-card-r1")).toHaveTextContent(ROUTE_TEXT.noShare);
    expect(screen.getByTestId("route-card-r1")).not.toHaveTextContent("50%");
  });
  it("ไม่มีค่าประมาณแสดงเวลาเดียว ไม่ใช่ช่วงที่แต่งขึ้น", () => {
    const c = candidate("r1", { estimatedS: undefined });
    render(
      <RouteOptionsPanel
        candidates={[c]}
        assignedId="r1"
        selectedId="r1"
        distributed
        statusLabel="SIMULATED"
        asOf="2026-11-30T04:00:00Z"
        onSelect={() => {}}
      />,
    );
    expect(screen.getByTestId("route-card-r1")).not.toHaveTextContent("20–20");
  });
});
describe("useRouteSelection", () => {
  it("ไม่มีเส้นที่ระบบจัดและไม่มีผู้สมัครไม่พัง", () => {
    function Probe() {
      const { selectedId } = useRouteSelection([], undefined);
      return <output data-testid="s">{String(selectedId)}</output>;
    }
    render(<Probe />);
    expect(screen.getByTestId("s")).toHaveTextContent("undefined");
  });
});
