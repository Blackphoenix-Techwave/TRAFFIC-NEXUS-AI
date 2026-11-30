import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EndpointPicker, type EndpointKey } from "..";
import type { LonLat } from "../routes/types";
import { ENDPOINT_TEXT, INCIDENT_TEXT } from "../strings";
import { fakeMaps, theMap } from "./fake-map";

vi.mock("react-map-gl/maplibre", async () => (await import("./fake-map")).rglModule());
vi.mock("@/hooks/useAttribution", () => ({ useAttribution: () => null }));

const inside = { lng: 100.5, lat: 13.75 };

/** ผู้เรียกจำลอง: เก็บจุดตามที่ onPick ส่งมา เหมือนหน้าเลือกเส้นทาง */
function Harness({ onPick, initial = {} }: { onPick?: (k: EndpointKey, p: LonLat) => void; initial?: { from?: LonLat; to?: LonLat } }) {
  const [pts, setPts] = useState<{ from: LonLat | null; to: LonLat | null }>({
    from: initial.from ?? null,
    to: initial.to ?? null,
  });
  return (
    <EndpointPicker
      from={pts.from}
      to={pts.to}
      onPick={(k, p) => {
        onPick?.(k, p);
        setPts((s) => ({ ...s, [k]: p }));
      }}
    />
  );
}

const centerButton = () => screen.getByRole("button", { name: INCIDENT_TEXT.useCenter });
const targetItem = (k: EndpointKey) => screen.getByRole("radio", { name: ENDPOINT_TEXT.target[k] });
const ready = () => waitFor(() => expect(centerButton()).toBeEnabled());

beforeEach(() => {
  fakeMaps.length = 0;
});
afterEach(() => vi.useRealTimers());

describe("EndpointPicker (ปักหมุดต้นทางและปลายทาง)", () => {
  it("เริ่มที่ต้นทาง ปักแล้วเลื่อนไปปลายทางเอง และหมุดทั้งสองขึ้น", async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await ready();
    expect(targetItem("from")).toHaveAttribute("aria-checked", "true");

    theMap().center = { lng: 100.5, lat: 13.75 };
    await userEvent.click(centerButton());
    expect(onPick).toHaveBeenLastCalledWith("from", [100.5, 13.75]);
    expect(screen.getByRole("img", { name: ENDPOINT_TEXT.markerLabel.from })).toBeInTheDocument();
    expect(targetItem("to")).toHaveAttribute("aria-checked", "true");

    theMap().center = { lng: 100.6, lat: 13.8 };
    await userEvent.click(centerButton());
    expect(onPick).toHaveBeenLastCalledWith("to", [100.6, 13.8]);
    expect(screen.getByRole("img", { name: ENDPOINT_TEXT.markerLabel.to })).toBeInTheDocument();
  });

  it("คลิกขวาบนแผนที่ปักจุดที่เลือกไว้", async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await ready();
    await userEvent.click(targetItem("to"));
    theMap().fire("contextmenu", { lngLat: inside, originalEvent: { preventDefault: vi.fn() } });
    expect(onPick).toHaveBeenCalledWith("to", [100.5, 13.75]);
  });

  it("กดค้างบนมือถือปักจุด", async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await ready();
    vi.useFakeTimers();
    theMap().fire("touchstart", { lngLat: inside, points: [{ x: 10, y: 10 }] });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(onPick).toHaveBeenCalledWith("from", [100.5, 13.75]);
  });

  it("ปักต้นทางใหม่เมื่อมีปลายทางแล้ว ไม่เลื่อนไปปลายทาง", async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} initial={{ to: [100.6, 13.8] }} />);
    await ready();
    await userEvent.click(centerButton());
    expect(onPick).toHaveBeenLastCalledWith("from", [100.5, 13.75]);
    expect(targetItem("from")).toHaveAttribute("aria-checked", "true");
  });

  it("มีต้นทางแล้ว เริ่มที่ปลายทาง", async () => {
    render(<Harness initial={{ from: [100.5, 13.75] }} />);
    await ready();
    expect(targetItem("to")).toHaveAttribute("aria-checked", "true");
  });

  it("จุดนอกพื้นที่บริการไม่ส่ง และบอกผู้ใช้", async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await ready();
    theMap().center = { lng: 99, lat: 13.75 };
    await userEvent.click(centerButton());
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText(INCIDENT_TEXT.outOfArea)).toBeInTheDocument();
  });

  it("เลิกใช้แล้วถอด listener ออกจากแผนที่", async () => {
    const { unmount } = render(<Harness />);
    await ready();
    const map = theMap();
    unmount();
    const left = [...map.listeners.values()].reduce((n, s) => n + s.size, 0);
    expect(left).toBe(0);
  });
});
