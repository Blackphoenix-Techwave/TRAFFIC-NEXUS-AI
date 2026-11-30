import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RouteScreen } from "../route-screen";
import type { TripEndpoints } from "../trip-types";

const SILOM = { id: "p1", name: "สีลม", kind: "road", lonlat: [100.53, 13.72] };
const CENTER = { label: "ที่ทำงาน", lonlat: [100.6, 13.8] as [number, number] };

function mockApi(trip: unknown = { jobId: "job-1" }, tripStatus = 200) {
  const fn = vi.fn(async (url: string) => {
    if (url === "/api/search") return Response.json({ places: [SILOM] });
    if (url === "/api/trips") return Response.json(trip, { status: tripStatus });
    return new Response("", { status: 404 });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

function Harness({ initial }: { initial: TripEndpoints }) {
  const [value, setValue] = useState(initial);
  return <RouteScreen value={value} onChange={setValue} />;
}

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

describe("RouteScreen ตาม B1-PublicRoute", () => {
  it("มีโครงตาม accessibility tree ของ spec", () => {
    render(<Harness initial={{ from: null, to: CENTER }} />);
    expect(screen.getByRole("heading", { level: 1, name: "ออกตอนไหนดี?" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "จุดเริ่มต้นและปลายทาง" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "จุดเริ่มต้น" })).toBeInTheDocument();
    const to = screen.getByRole("link", { name: /^ปลายทาง: ที่ทำงาน/ });
    expect(to).toHaveAttribute("href", "/search");
    const nav = screen.getByRole("navigation", { name: "เมนูหลัก" });
    const hrefs = within(nav)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/", "/route", "/report", "/forecast", "/nearby"]);
  });

  it("ยังไม่เลือกปลายทาง: ปุ่มขอเดินทางกดไม่ได้", () => {
    render(<Harness initial={{ from: null, to: null }} />);
    expect(screen.getByRole("button", { name: "ขอเดินทาง" })).toBeDisabled();
  });

  it("ค้นหาจุดเริ่มต้น เลือก แล้วขอเดินทาง ส่งพิกัดใน body และไม่เก็บพิกัดลง storage", async () => {
    const fn = mockApi({ jobId: "job-1" });
    const user = userEvent.setup();
    render(<Harness initial={{ from: null, to: CENTER }} />);
    await user.type(screen.getByRole("textbox", { name: "จุดเริ่มต้น" }), "สีลม");
    await user.click(await screen.findByRole("button", { name: /สีลม/ }));
    expect(screen.getByRole("textbox", { name: "จุดเริ่มต้น" })).toHaveValue("สีลม");
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    expect(await screen.findByRole("status")).toHaveTextContent("ส่งคำขอแล้ว AI กำลังจัดเส้นทาง");
    const call = fn.mock.calls.find(([u]) => u === "/api/trips") as unknown as [string, RequestInit];
    expect(JSON.parse(call[1].body as string)).toEqual({
      from: [100.53, 13.72],
      to: [100.6, 13.8],
    });
    // job ยังไม่มี tripId จึงไม่เก็บอะไร
    expect(sessionStorage.length).toBe(0);
  });

  it("ได้ trip: เก็บเฉพาะ tripId ใน sessionStorage", async () => {
    mockApi({ trip: { id: "trip-9" } });
    const user = userEvent.setup();
    render(<Harness initial={{ from: { label: "บ้าน", lonlat: [100.5, 13.7] }, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    expect(await screen.findByRole("status")).toHaveTextContent("จัดเส้นทางให้แล้ว");
    expect(Object.keys(sessionStorage)).toEqual(["tn-trip-id"]);
    expect(sessionStorage.getItem("tn-trip-id")).toBe("trip-9");
  });

  it.each([
    ["OUT_OF_AREA", 400, "จุดที่เลือกอยู่นอกพื้นที่บริการ (กรุงเทพมหานคร)"],
    ["RATE_LIMITED", 429, "ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่"],
    ["INTERNAL", 500, "ระบบไม่พร้อมใช้งาน ลองใหม่อีกครั้งในอีกสักครู่"],
  ])("ข้อผิดพลาด %s แสดงข้อความไทยใน role=alert", async (code, status, text) => {
    mockApi({ error: { code, message: "x" } }, status);
    const user = userEvent.setup();
    render(<Harness initial={{ from: { label: "บ้าน", lonlat: [100.5, 13.7] }, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(text));
  });

  it("ต้นทางกับปลายทางที่เดียวกัน: ไม่เรียก API", async () => {
    const fn = mockApi();
    const user = userEvent.setup();
    render(<Harness initial={{ from: { ...CENTER }, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    expect(screen.getByRole("alert")).toHaveTextContent("ต้นทางกับปลายทางเป็นที่เดียวกัน");
    expect(fn).not.toHaveBeenCalled();
  });

  it("ปุ่มสลับ: ต้นทางกับปลายทางสลับกัน", async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ from: { label: "บ้าน", lonlat: [100.5, 13.7] }, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "สลับต้นทางกับปลายทาง" }));
    expect(screen.getByRole("textbox", { name: "จุดเริ่มต้น" })).toHaveValue("ที่ทำงาน");
    expect(screen.getByRole("link", { name: /^ปลายทาง: บ้าน/ })).toBeInTheDocument();
  });
});
