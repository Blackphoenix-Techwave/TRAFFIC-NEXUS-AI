import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportForm, triageOf } from "../report-panel";
import { TestloadPanel } from "../testload-panel";
import { mockFetch } from "./trip-fixtures";

const SILOM = { id: "p1", name: "สีลม", kind: "road", lonlat: [100.53, 13.72] };
const SIAM = { id: "p2", name: "สยาม", kind: "place", lonlat: [100.53, 13.74] };

afterEach(() => vi.unstubAllGlobals());

async function pickPlaces(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("searchbox", { name: "ต้นทาง" }), "สีลม");
  await user.click(await screen.findByRole("button", { name: /สีลม/ }));
  await user.type(screen.getByRole("searchbox", { name: "ปลายทาง" }), "สยาม");
  await user.click(await screen.findByRole("button", { name: /สยาม/ }));
}

const searchRoute = (init?: RequestInit) => {
  const q = JSON.parse((init?.body as string) ?? "{}").q;
  return Response.json({ places: q === "สีลม" ? [SILOM] : [SIAM] });
};

describe("TestloadPanel (UX5 ข้อ 1)", () => {
  it("ป้าย SIMULATED แสดงถาวร ก่อนสร้างคำขอใดๆ", () => {
    render(<TestloadPanel pin={null} onOperatorError={() => {}} />);
    const panel = screen.getByTestId("testload-panel");
    expect(panel.querySelector('[data-status="SIMULATED"]')).not.toBeNull();
  });

  it("สร้างคำขอทดสอบ: ส่งต้นทาง ปลายทาง จำนวน และ PIN แล้วแสดงผลจาก job เป็นข้อความธรรมดา", async () => {
    const onChanged = vi.fn();
    const fn = mockFetch({
      "POST /api/search": searchRoute,
      "POST /api/testload": () => Response.json({ jobId: "job-t", labels: ["SIMULATED"] }),
      "GET /api/jobs/job-t": () =>
        Response.json({
          id: "job-t",
          status: "done",
          kind: "testload",
          trace: [{ step: "testload", status: "done", atS: 1, noteTh: "สร้างคำขอทดสอบ SIMULATED 5 รายการ (r1 3, r2 2)" }],
          mode: "testload",
          tripId: null,
          policyId: "pol-1",
        }),
    });
    const user = userEvent.setup();
    render(<TestloadPanel pin="1234" onOperatorError={() => {}} onChanged={onChanged} />);
    await pickPlaces(user);
    const count = screen.getByLabelText("จำนวนคำขอ (1–100)");
    await user.clear(count);
    await user.type(count, "5");
    await user.click(screen.getByRole("button", { name: "สร้างคำขอทดสอบ" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "สร้างคำขอทดสอบ SIMULATED 5 รายการ (r1 3, r2 2)",
    );
    const call = fn.mock.calls.find(([u]) => u === "/api/testload");
    const init = call?.[1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({
      from: [100.53, 13.72],
      to: [100.53, 13.74],
      count: 5,
    });
    expect((init.headers as Record<string, string>)["x-operator-pin"]).toBe("1234");
    expect(onChanged).toHaveBeenCalled();
  });

  it.each(["0", "101", "2.5"])("จำนวน %s ไม่ผ่าน: ปุ่มสร้างกดไม่ได้และบอกเหตุผล", async (v) => {
    const user = userEvent.setup();
    render(<TestloadPanel pin={null} onOperatorError={() => {}} />);
    const count = screen.getByLabelText("จำนวนคำขอ (1–100)");
    await user.clear(count);
    await user.type(count, v);
    expect(screen.getByRole("button", { name: "สร้างคำขอทดสอบ" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("จำนวนต้องเป็นจำนวนเต็ม 1 ถึง 100");
  });

  it("ยังไม่เลือกต้นทางปลายทาง: บอกให้เลือก ไม่เรียก API", async () => {
    const fn = mockFetch({});
    const user = userEvent.setup();
    render(<TestloadPanel pin={null} onOperatorError={() => {}} />);
    await user.click(screen.getByRole("button", { name: "สร้างคำขอทดสอบ" }));
    expect(screen.getByRole("alert")).toHaveTextContent("เลือกต้นทางและปลายทางจากผลค้นหาก่อน");
    expect(fn).not.toHaveBeenCalled();
  });

  it("ปุ่มล้าง: เรียก DELETE /testload แล้วบอกจำนวนที่ลบ", async () => {
    const fn = mockFetch({ "DELETE /api/testload": () => Response.json({ removed: 7 }) });
    const user = userEvent.setup();
    render(<TestloadPanel pin={null} onOperatorError={() => {}} />);
    await user.click(screen.getByRole("button", { name: "ล้างคำขอทดสอบทั้งหมด" }));
    expect(await screen.findByRole("status")).toHaveTextContent("ลบคำขอทดสอบแล้ว 7 รายการ");
    expect(fn.mock.calls.some(([u, i]) => u === "/api/testload" && i?.method === "DELETE")).toBe(true);
  });

  it("PIN ผิด: ส่งต่อให้หน้าเจ้าหน้าที่ล้าง PIN", async () => {
    const onOperatorError = vi.fn();
    mockFetch({
      "DELETE /api/testload": () =>
        Response.json({ error: { code: "PIN_INVALID", message: "x" } }, { status: 401 }),
    });
    const user = userEvent.setup();
    render(<TestloadPanel pin="0000" onOperatorError={onOperatorError} />);
    await user.click(screen.getByRole("button", { name: "ล้างคำขอทดสอบทั้งหมด" }));
    await waitFor(() => expect(onOperatorError).toHaveBeenCalled());
  });
});

describe("ReportForm (UX5 ข้อ 2)", () => {
  it("ยังไม่เลือกจุด: บอกให้เลือกจุด ไม่เรียก API", async () => {
    const fn = mockFetch({});
    const user = userEvent.setup();
    render(<ReportForm point={null} onClearPoint={() => {}} />);
    expect(screen.getByText("ยังไม่ได้เลือกจุด")).toBeInTheDocument();
    await user.type(screen.getByLabelText("เกิดอะไรขึ้น"), "รถชน");
    await user.click(screen.getByRole("button", { name: "ส่งรายงาน" }));
    expect(screen.getByRole("alert")).toHaveTextContent("เลือกจุดบนแผนที่ก่อน");
    expect(fn).not.toHaveBeenCalled();
  });

  it("ส่งข้อความ + จุดทาง POST body แล้วแสดงสถานะคัดกรองจนเสร็จ", async () => {
    let polls = 0;
    const onClearPoint = vi.fn();
    const fn = mockFetch({
      "POST /api/incidents": () =>
        Response.json({ incident: { id: "u-1", status: "pending_triage", triage: null } }),
      "GET /api/incidents": () => {
        polls += 1;
        const done = polls >= 2;
        return Response.json({
          incidents: [
            {
              id: "u-1",
              status: done ? "triaged" : "pending_triage",
              triage: done ? { relevant: true, type: "accident" } : null,
            },
          ],
        });
      },
    });
    const user = userEvent.setup();
    render(<ReportForm point={[100.5, 13.7]} onClearPoint={onClearPoint} triagePollMs={20} />);
    expect(screen.getByText("เลือกจุดแล้ว")).toBeInTheDocument();
    await user.type(screen.getByLabelText("เกิดอะไรขึ้น"), "รถชน 2 คัน");
    await user.click(screen.getByRole("button", { name: "ส่งรายงาน" }));
    const status = await screen.findByTestId("triage-status");
    await waitFor(() => expect(status).toHaveTextContent("● AI คัดกรองแล้ว · ประเภท: accident"));
    const call = fn.mock.calls.find(([u, i]) => u === "/api/incidents" && i?.method === "POST");
    expect(JSON.parse((call?.[1] as RequestInit).body as string)).toEqual({
      lonlat: [100.5, 13.7],
      text: "รถชน 2 คัน",
    });
    for (const [url] of fn.mock.calls) expect(url).not.toMatch(/100\.|13\./);
    expect(onClearPoint).toHaveBeenCalled();
  });

  it("AI ไม่พร้อม: บอกว่ารับรายงานไม่ได้", async () => {
    mockFetch({
      "POST /api/incidents": () =>
        Response.json({ error: { code: "AI_UNAVAILABLE", message: "x" } }, { status: 503 }),
    });
    const user = userEvent.setup();
    render(<ReportForm point={[100.5, 13.7]} onClearPoint={() => {}} />);
    await user.type(screen.getByLabelText("เกิดอะไรขึ้น"), "รถชน");
    await user.click(screen.getByRole("button", { name: "ส่งรายงาน" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "ระบบ AI ยังไม่พร้อม ขณะนี้รับรายงานไม่ได้",
    );
  });

  it("ไม่มีปุ่มโหวตหรือปุ่มที่ไม่มีระบบรองรับ (UX5 ข้อ 3)", () => {
    render(<ReportForm point={[100.5, 13.7]} onClearPoint={() => {}} />);
    expect(screen.queryByRole("button", { name: /ยังอยู่|ไม่มีแล้ว|แนบรูป/ })).toBeNull();
  });

  it("triageOf: dismissed และรายการที่หาไม่เจอ", () => {
    expect(triageOf({ incidents: [{ id: "u-1", status: "dismissed" }] }, "u-1").status).toBe(
      "dismissed",
    );
    expect(triageOf({ incidents: [] }, "u-1").status).toBe("unknown");
    expect(triageOf(null, "u-1").status).toBe("unknown");
  });
});
