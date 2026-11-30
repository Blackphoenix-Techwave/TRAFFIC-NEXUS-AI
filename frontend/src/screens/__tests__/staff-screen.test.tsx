import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CorridorView, DistributionView } from "../staff-types";
import { StaffScreen } from "../staff-screen";
import { makePolicy, mockFetch } from "./trip-fixtures";

const NO_POLL = 1_000_000;

function corridor(over: Partial<CorridorView> = {}): CorridorView {
  const p = makePolicy();
  return {
    id: "c1",
    policyId: "pol-1",
    decidedAt: "2026-11-30T05:00:00Z",
    validUntil: "2026-11-30T05:10:00Z",
    expired: false,
    trigger: "เหตุใหม่บน ถ.สายกลาง",
    summaryTh: "กระจายไปทางด่วนมากกว่า",
    summaryHidden: false,
    adjustments: p.adjustments,
    evidence: p.evidence,
    sources: p.sources,
    candidates: [
      {
        id: "r1",
        share: 70,
        appliedShare: 60,
        roadNames: ["ทางด่วน"],
        assigned: { user: 2, simulated: 4 },
        active: { user: 2, simulated: 4 },
      },
      {
        id: "r2",
        share: 30,
        appliedShare: 40,
        roadNames: ["ถ.สายกลาง"],
        reasonHidden: true,
        assigned: { user: 1, simulated: 3 },
        active: { user: 1, simulated: 3 },
      },
    ],
    activeTrips: { user: 3, simulated: 7 },
    lastError: null,
    deciding: false,
    ...over,
  };
}

function view(over: Partial<DistributionView> = {}): DistributionView {
  return {
    enabled: true,
    modelCalls: 4,
    corridors: [corridor()],
    noteTh: "ผลในแบบจำลองและในผู้ใช้ของเราเท่านั้น ทริปเดิมไม่เปลี่ยนเส้นจนกว่าผู้ใช้จะกดรับข้อเสนอ",
    ...over,
  };
}

const config = (pin: boolean) => () => Response.json({ operatorPinRequired: pin });

function renderStaff(pollMs = NO_POLL) {
  return render(<StaffScreen view="staff" onViewChange={() => {}} pollMs={pollMs} />);
}

afterEach(() => vi.unstubAllGlobals());

describe("StaffScreen (UX4)", () => {
  it("เห็นการกระจายสด: สถานะ AI จำนวนผู้ใช้จริงเทียบคำขอทดสอบ และสัดส่วนเป้าเทียบที่จัดจริง", async () => {
    mockFetch({
      "GET /api/config": config(false),
      "GET /api/distribution": () => Response.json(view()),
    });
    renderStaff();
    const auto = await screen.findByRole("region", { name: "AI กระจายอัตโนมัติ" });
    expect(auto).toHaveTextContent("เปิดอยู่");
    expect(auto).toHaveTextContent("เรียกโมเดลแล้ว 4 ครั้ง");
    const card = screen.getByTestId("corridor-c1");
    expect(card).toHaveTextContent("ผู้ใช้จริง");
    expect(card).toHaveTextContent("คำขอทดสอบ (SIMULATED)");
    // assigned รวม 10: r1 ได้ 6 = 60%, r2 ได้ 4 = 40%
    expect(screen.getByTestId("candidate-r1")).toHaveTextContent(
      "เป้า 70% · หลังตรวจกรอบ 60% · จัดจริง 60%",
    );
    expect(screen.getByTestId("candidate-r1")).toHaveTextContent("ผู้ใช้ 2 · ทดสอบ 4 (SIMULATED)");
    expect(screen.getByTestId("candidate-r2")).toHaveTextContent("จัดจริง 40%");
    expect(screen.getByText(/ทริปเดิมไม่เปลี่ยนเส้นจนกว่าผู้ใช้จะกดรับข้อเสนอ/)).toBeInTheDocument();
  });

  it("เหตุผล เหตุที่ตัดสินใหม่ การปรับตามกรอบ หลักฐาน และสถานะแหล่ง", async () => {
    mockFetch({
      "GET /api/config": config(false),
      "GET /api/distribution": () => Response.json(view()),
    });
    const user = userEvent.setup();
    renderStaff();
    const card = await screen.findByTestId("corridor-c1");
    expect(card).toHaveTextContent("AI แนะนำ: กระจายไปทางด่วนมากกว่า");
    expect(card).toHaveTextContent("เหตุที่ตัดสินใหม่: เหตุใหม่บน ถ.สายกลาง");
    expect(within(card).getByTestId("hidden-notice")).toHaveTextContent("เหตุผลของเส้น r2 ถูกซ่อน");
    await user.click(within(card).getByRole("button", { name: "การปรับตามกรอบ" }));
    expect(card).toHaveTextContent("r3 ช้ากว่าเส้นดีสุดเกิน 25% จึงได้สัดส่วน 0");
    expect(within(card).getByRole("region", { name: "สถานะแหล่งข้อมูล" })).toHaveTextContent(
      "กล้อง■ ใช้ไม่ได้",
    );
  });

  it("หยุดการกระจายต้องยืนยันก่อน: ยกเลิกไม่เรียก API ยืนยันแล้วส่ง enabled:false", async () => {
    let enabled = true;
    const fn = mockFetch({
      "GET /api/config": config(false),
      "GET /api/distribution": () => Response.json(view({ enabled })),
      "POST /api/distribution/enabled": (init) => {
        enabled = JSON.parse(init?.body as string).enabled;
        return Response.json({ enabled });
      },
    });
    const user = userEvent.setup();
    renderStaff();
    await user.click(await screen.findByRole("button", { name: "หยุดการกระจาย" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("หยุดการกระจายโดย AI?");
    await user.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(fn.mock.calls.some(([u]) => u === "/api/distribution/enabled")).toBe(false);
    await user.click(screen.getByRole("button", { name: "หยุดการกระจาย" }));
    await user.click(await screen.findByRole("button", { name: "ยืนยัน" }));
    const call = fn.mock.calls.find(([u]) => u === "/api/distribution/enabled");
    expect(JSON.parse((call?.[1] as RequestInit).body as string)).toEqual({ enabled: false });
    const auto = await screen.findByRole("region", { name: "AI กระจายอัตโนมัติ" });
    await waitFor(() => expect(auto).toHaveTextContent("หยุดอยู่"));
    expect(screen.getByRole("button", { name: "ให้ AI ตัดสินใหม่" })).toBeDisabled();
  });

  it("ให้ AI ตัดสินใหม่: รอ job จนเสร็จ", async () => {
    mockFetch({
      "GET /api/config": config(false),
      "GET /api/distribution": () => Response.json(view()),
      "POST /api/distribution/corridors/c1/refresh": () => Response.json({ jobId: "job-r" }),
      "GET /api/jobs/job-r": () =>
        Response.json({ id: "job-r", status: "done", kind: "refresh", trace: [], mode: "ai", tripId: null, policyId: "pol-2" }),
    });
    const user = userEvent.setup();
    renderStaff();
    await user.click(await screen.findByRole("button", { name: "ให้ AI ตัดสินใหม่" }));
    expect(await screen.findByText("AI ตัดสินใหม่แล้ว")).toBeInTheDocument();
  });

  it("ตัดสินใหม่ถี่เกินไป (RATE_LIMITED): แสดงข้อความไทย", async () => {
    mockFetch({
      "GET /api/config": config(false),
      "GET /api/distribution": () => Response.json(view()),
      "POST /api/distribution/corridors/c1/refresh": () =>
        Response.json({ error: { code: "RATE_LIMITED", message: "x" } }, { status: 429 }),
    });
    const user = userEvent.setup();
    renderStaff();
    await user.click(await screen.findByRole("button", { name: "ให้ AI ตัดสินใหม่" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "ระบบมีงานค้างมาก รอสักครู่แล้วลองใหม่",
    );
  });

  it("ต้องใช้ PIN: ส่ง PIN ทาง header และ PIN ผิดไม่ถูกส่งซ้ำอัตโนมัติ", async () => {
    const fn = mockFetch({
      "GET /api/config": config(true),
      "GET /api/distribution": () =>
        Response.json({ error: { code: "PIN_INVALID", message: "x" } }, { status: 401 }),
    });
    const user = userEvent.setup();
    renderStaff(30);
    await user.type(await screen.findByLabelText("PIN เจ้าหน้าที่"), "1234");
    await user.click(screen.getByRole("button", { name: "เข้าใช้" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("PIN ไม่ถูกต้อง ตรวจแล้วใส่ใหม่");
    const calls = () => fn.mock.calls.filter(([u]) => u === "/api/distribution");
    expect(calls()).toHaveLength(1);
    const headers = (calls()[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers["x-operator-pin"]).toBe("1234");
    // รอเกินรอบ polling หลายรอบ: ไม่มีการเรียกซ้ำด้วย PIN ผิด
    await new Promise((r) => setTimeout(r, 150));
    expect(calls()).toHaveLength(1);
    expect(screen.getByLabelText("PIN เจ้าหน้าที่")).toHaveValue("");
  });

  it("ไม่มีช่วงเส้นทาง: บอกว่ายังไม่มีการเดินทางที่ระบบกระจาย", async () => {
    mockFetch({
      "GET /api/config": config(false),
      "GET /api/distribution": () => Response.json(view({ corridors: [] })),
    });
    renderStaff();
    expect(await screen.findByText("ยังไม่มีการเดินทางที่ระบบกระจาย")).toBeInTheDocument();
  });

  it("server ล่ม: แสดงข้อความไทย ไม่แต่งตัวเลข", async () => {
    mockFetch({
      "GET /api/config": config(false),
      "GET /api/distribution": () =>
        Response.json({ error: { code: "INTERNAL", message: "x" } }, { status: 500 }),
    });
    renderStaff();
    expect(await screen.findByRole("alert")).toHaveTextContent("ระบบไม่พร้อมใช้งาน");
    expect(screen.queryByTestId("corridor-c1")).toBeNull();
  });
});
