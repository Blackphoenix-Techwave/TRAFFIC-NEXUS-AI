import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportScreen } from "../report-screen";
import { mockFetch } from "./trip-fixtures";

const loc = vi.hoisted(() => ({
  result: { ok: true, point: { lat: 13.73, lng: 100.52 } } as unknown,
}));
vi.mock("@/map/location", () => ({ requestLocation: () => Promise.resolve(loc.result) }));

afterEach(() => {
  vi.unstubAllGlobals();
  loc.result = { ok: true, point: { lat: 13.73, lng: 100.52 } };
});

describe("ReportScreen ตาม D8-QuickReport", () => {
  it("มีโครงตาม accessibility tree ของ spec", () => {
    render(<ReportScreen />);
    expect(screen.getByRole("heading", { level: 1, name: "แจ้งเหตุด่วน" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(
      "เกิดอะไรขึ้น? แตะครั้งเดียว ส่งทันที",
    );
    for (const name of ["อุบัติเหตุ", "น้ำท่วม", "ก่อสร้าง / ปิดเลน", "รถติดสะสม"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "เรื่องอื่น หรือแจ้งแบบละเอียด →" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "กลับ" })).toHaveAttribute("href", "/");
    const nav = screen.getByRole("navigation", { name: "เมนูหลัก" });
    expect(within(nav).getByRole("link", { name: "แจ้งเหตุ" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("ไม่อ้างว่ารถหยุดนิ่ง เพราะระบบไม่ได้วัดความเร็ว", () => {
    render(<ReportScreen />);
    expect(screen.queryByText(/รถหยุดนิ่ง/)).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent("ห้ามใช้โทรศัพท์ขณะขับรถ");
  });

  it("ยังไม่ระบุตำแหน่ง: แตะประเภทแล้วบอกให้ระบุก่อน ไม่เรียก API", async () => {
    const fn = mockFetch({});
    const user = userEvent.setup();
    render(<ReportScreen />);
    expect(screen.getByText("ยังไม่ได้ระบุตำแหน่ง")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "อุบัติเหตุ" }));
    expect(screen.getByRole("alert")).toHaveTextContent("ระบุตำแหน่งก่อน แล้วแตะประเภทเหตุ");
    expect(fn).not.toHaveBeenCalled();
  });

  it("ใช้ตำแหน่งของฉัน แล้วแตะประเภทครั้งเดียว ส่งทันที และแสดงสถานะคัดกรอง", async () => {
    let polls = 0;
    const fn = mockFetch({
      "POST /api/incidents": () =>
        Response.json({ incident: { id: "u-9", status: "pending_triage", triage: null } }),
      "GET /api/incidents": () => {
        polls += 1;
        return Response.json({
          incidents: [{ id: "u-9", status: polls >= 2 ? "triaged" : "pending_triage" }],
        });
      },
    });
    const user = userEvent.setup();
    render(<ReportScreen />);
    await user.click(screen.getByRole("button", { name: "ใช้ตำแหน่งของฉัน" }));
    expect(await screen.findByText("ตำแหน่งของฉัน")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "น้ำท่วม" }));
    expect(await screen.findByText("ส่งรายงานแล้ว: น้ำท่วม")).toBeInTheDocument();
    const call = fn.mock.calls.find(([u, i]) => u === "/api/incidents" && i?.method === "POST");
    expect(JSON.parse((call?.[1] as RequestInit).body as string)).toEqual({
      lonlat: [100.52, 13.73],
      text: "น้ำท่วม",
    });
    for (const [url] of fn.mock.calls) expect(url).not.toMatch(/100\.|13\./);
    // ไม่มีปุ่มที่ระบบยังไม่รองรับ
    expect(screen.queryByRole("button", { name: "เลิกทำ" })).toBeNull();
    await waitFor(
      () => expect(screen.getByTestId("triage-status")).toHaveTextContent("● AI คัดกรองแล้ว"),
      { timeout: 5000 },
    );
  }, 10000);

  it("ปฏิเสธสิทธิ์ตำแหน่ง: บอกวิธีแก้เป็นภาษาไทย", async () => {
    loc.result = { ok: false, reason: "denied" };
    const user = userEvent.setup();
    render(<ReportScreen />);
    await user.click(screen.getByRole("button", { name: "ใช้ตำแหน่งของฉัน" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง");
  });

  it("AI ไม่พร้อม: บอกว่ารับรายงานไม่ได้", async () => {
    mockFetch({
      "POST /api/incidents": () =>
        Response.json({ error: { code: "AI_UNAVAILABLE", message: "x" } }, { status: 503 }),
    });
    const user = userEvent.setup();
    render(<ReportScreen />);
    await user.click(screen.getByRole("button", { name: "ใช้ตำแหน่งของฉัน" }));
    await screen.findByText("ตำแหน่งของฉัน");
    await user.click(screen.getByRole("button", { name: "อุบัติเหตุ" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "ระบบ AI ยังไม่พร้อม ขณะนี้รับรายงานไม่ได้",
    );
  });

  it("แจ้งแบบละเอียด: เปิดฟอร์มข้อความในหน้าเดียวกัน", async () => {
    const user = userEvent.setup();
    render(<ReportScreen />);
    const toggle = screen.getByRole("button", { name: "เรื่องอื่น หรือแจ้งแบบละเอียด →" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("เกิดอะไรขึ้น")).toBeInTheDocument();
  });
});
