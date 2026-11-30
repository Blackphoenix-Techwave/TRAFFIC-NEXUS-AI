import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RouteScreen } from "../route-screen";
import { useTripResult } from "../use-trip-result";
import type { TripEndpoints } from "../trip-types";
import { makeJob, makePolicy, makeTrip, mockFetch } from "./trip-fixtures";

const SILOM = { id: "p1", name: "สีลม", kind: "road", lonlat: [100.53, 13.72] };
const CENTER = { label: "ที่ทำงาน", lonlat: [100.6, 13.8] as [number, number] };
const HOME = { label: "บ้าน", lonlat: [100.5, 13.7] as [number, number] };

// เหมือน App: ทริปและเส้นที่เลือกอยู่นอก RouteScreen
function Harness({ initial }: { initial: TripEndpoints }) {
  const [value, setValue] = useState(initial);
  const trip = useTripResult();
  const [selectedId, setSelectedId] = useState<string | undefined>();
  return (
    <RouteScreen
      value={value}
      onChange={setValue}
      result={trip.state}
      onRequested={trip.start}
      selection={{ selectedId, onSelect: setSelectedId }}
    />
  );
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

  it("ค้นหาจุดเริ่มต้น เลือก ขอเดินทาง รอ job แล้วแสดงผล AI พิกัดอยู่ใน body เท่านั้น", async () => {
    const fn = mockFetch({
      "POST /api/search": () => Response.json({ places: [SILOM] }),
      "POST /api/trips": () => Response.json({ jobId: "job-1" }),
      "GET /api/jobs/job-1": () => Response.json(makeJob()),
      "GET /api/trips/trip-1": () => Response.json({ trip: makeTrip(), policy: makePolicy() }),
    });
    const user = userEvent.setup();
    render(<Harness initial={{ from: null, to: CENTER }} />);
    await user.type(screen.getByRole("textbox", { name: "จุดเริ่มต้น" }), "สีลม");
    await user.click(await screen.findByRole("button", { name: /สีลม/ }));
    expect(screen.getByRole("textbox", { name: "จุดเริ่มต้น" })).toHaveValue("สีลม");
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    expect(await screen.findByTestId("ai-answer-text")).toHaveTextContent(
      "AI แนะนำ: ทางด่วนเร็วกว่าและ ถ.สายกลางมีอุบัติเหตุ",
    );
    const call = fn.mock.calls.find(([u, i]) => u === "/api/trips" && i?.method === "POST");
    expect(JSON.parse((call?.[1] as RequestInit).body as string)).toEqual({
      from: [100.53, 13.72],
      to: [100.6, 13.8],
    });
    for (const [url] of fn.mock.calls) expect(url).not.toMatch(/100\.|13\./);
    expect(Object.keys(sessionStorage)).toEqual(["tn-trip-id"]);
    expect(sessionStorage.getItem("tn-trip-id")).toBe("trip-1");
  });

  it("ได้ trip ทันที: โหลดผลและเก็บเฉพาะ tripId", async () => {
    mockFetch({
      "POST /api/trips": () => Response.json({ trip: makeTrip({ id: "trip-9" }) }),
      "GET /api/trips/trip-9": () =>
        Response.json({ trip: makeTrip({ id: "trip-9" }), policy: makePolicy() }),
    });
    const user = userEvent.setup();
    render(<Harness initial={{ from: HOME, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    expect(await screen.findByTestId("ai-answer-text")).toBeInTheDocument();
    expect(Object.keys(sessionStorage)).toEqual(["tn-trip-id"]);
    expect(sessionStorage.getItem("tn-trip-id")).toBe("trip-9");
  });

  it.each([
    ["OUT_OF_AREA", 400, "จุดที่เลือกอยู่นอกพื้นที่บริการ (กรุงเทพมหานคร)"],
    ["RATE_LIMITED", 429, "ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่"],
    ["INTERNAL", 500, "ระบบไม่พร้อมใช้งาน ลองใหม่อีกครั้งในอีกสักครู่"],
  ])("ข้อผิดพลาด %s แสดงข้อความไทยใน role=alert", async (code, status, text) => {
    mockFetch({
      "POST /api/trips": () => Response.json({ error: { code, message: "x" } }, { status }),
    });
    const user = userEvent.setup();
    render(<Harness initial={{ from: HOME, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(text));
  });

  it("ต้นทางกับปลายทางที่เดียวกัน: ไม่เรียก API", async () => {
    const fn = mockFetch({});
    const user = userEvent.setup();
    render(<Harness initial={{ from: { ...CENTER }, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "ขอเดินทาง" }));
    expect(screen.getByRole("alert")).toHaveTextContent("ต้นทางกับปลายทางเป็นที่เดียวกัน");
    expect(fn).not.toHaveBeenCalled();
  });

  it("ปุ่มสลับ: ต้นทางกับปลายทางสลับกัน", async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ from: HOME, to: CENTER }} />);
    await user.click(screen.getByRole("button", { name: "สลับต้นทางกับปลายทาง" }));
    expect(screen.getByRole("textbox", { name: "จุดเริ่มต้น" })).toHaveValue("ที่ทำงาน");
    expect(screen.getByRole("link", { name: /^ปลายทาง: บ้าน/ })).toBeInTheDocument();
  });
});
