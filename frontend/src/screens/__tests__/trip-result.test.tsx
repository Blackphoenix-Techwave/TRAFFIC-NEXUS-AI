import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/api/app";
import { statusLabelOf, TripResult } from "../trip-result";
import { makeJob, makePolicy, makeTrip } from "./trip-fixtures";

afterEach(() => vi.unstubAllGlobals());

describe("TripResult (UX3)", () => {
  it("ระหว่างรอ: แสดงขั้นตอนสดจาก job.trace ตามลำดับ", () => {
    const job = makeJob({
      status: "running",
      trace: [
        { step: "context", status: "done", atS: 0.1 },
        { step: "ai", status: "running", atS: 0.5 },
      ],
    });
    render(<TripResult state={{ status: "deciding", job }} />);
    expect(screen.getByRole("status")).toHaveTextContent("AI กำลังวิเคราะห์");
    const steps = within(screen.getByRole("list", { name: "ขั้นตอนที่ระบบกำลังทำ" })).getAllByRole(
      "listitem",
    );
    expect(steps.map((s) => s.textContent)).toEqual([
      "รวมข้อมูลเสร็จ",
      "ถาม AIกำลังทำ",
      "ตรวจกรอบรอ",
      "จัดเส้นรอ",
    ]);
    expect(steps[1]).toHaveAttribute("aria-current", "step");
  });

  it("ผล: เหตุผลของ AI สัดส่วนทุกเส้น และเส้นที่ระบบจัดถูกเลือกไว้", () => {
    render(<TripResult state={{ status: "ready", trip: makeTrip(), policy: makePolicy() }} />);
    expect(screen.getByTestId("ai-answer-text")).toHaveTextContent(
      "AI แนะนำ: ทางด่วนเร็วกว่าและ ถ.สายกลางมีอุบัติเหตุ",
    );
    expect(screen.getByRole("heading", { name: "เส้นทาง · ออกตอนนี้" })).toBeInTheDocument();
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).toHaveAccessibleName(/สัดส่วน 70%/);
    expect(radios[1]).toHaveAccessibleName(/สัดส่วน 30%/);
    expect(radios[0]).toBeChecked();
    expect(screen.queryByTestId("not-distributed")).toBeNull();
  });

  it("หลักฐาน: ข้อความ ที่มา และ 'ไม่ยืนยัน' การปรับตามกรอบอยู่ในแผงอธิบาย", async () => {
    const user = userEvent.setup();
    render(<TripResult state={{ status: "ready", trip: makeTrip(), policy: makePolicy() }} />);
    await user.click(screen.getByRole("button", { name: "หลักฐานที่ AI ใช้" }));
    await user.click(screen.getByRole("button", { name: "การปรับตามกรอบ" }));
    const items = screen.getAllByTestId("explain-item").map((i) => i.textContent ?? "");
    expect(items[0]).toContain("อุบัติเหตุ ถ.สายกลาง · ที่มา: iTIC");
    expect(items[1]).toContain("ผู้ใช้แจ้งน้ำท่วม · ที่มา: ผู้ใช้ · ไม่ยืนยัน");
    expect(items[2]).toContain("r3 ช้ากว่าเส้นดีสุดเกิน 25% จึงได้สัดส่วน 0");
  });

  it("สถานะแหล่ง: ใช้ได้ / ใช้ไม่ได้ / เก่า / ไม่มีใกล้เส้น", () => {
    render(<TripResult state={{ status: "ready", trip: makeTrip(), policy: makePolicy() }} />);
    const region = screen.getByRole("region", { name: "สถานะแหล่งข้อมูล" });
    const text = region.textContent ?? "";
    expect(text).toContain("เหตุจราจร● ใช้ได้");
    expect(text).toContain("กล้อง■ ใช้ไม่ได้ · ไม่มีสิทธิ์ประมวลผลภาพ");
    expect(text).toContain("อากาศ▲ ข้อมูลเก่า");
    expect(text).toContain("กิจกรรม○ ไม่มีใกล้เส้น");
  });

  it("distributed:false ต่างชัด: ไม่มีการ์ด AI ไม่มีสัดส่วน บอกว่าได้เส้นเร็วสุดและเพราะอะไร", () => {
    const trip = makeTrip({ distributed: false, policyId: null, reasonTh: "AI ใช้ไม่ได้ชั่วคราว" });
    render(<TripResult state={{ status: "ready", trip, policy: null }} />);
    expect(screen.queryByTestId("ai-card")).toBeNull();
    const note = screen.getByTestId("not-distributed");
    expect(note).toHaveTextContent("ได้เส้นที่เร็วที่สุด");
    expect(note).toHaveTextContent("เหตุผล: AI ใช้ไม่ได้ชั่วคราว");
    expect(screen.getByRole("radio")).toHaveAccessibleName(/ไม่มีสัดส่วน/);
  });

  it("ข้อความจากโมเดลแสดงเป็นข้อความธรรมดา ไม่ render HTML", () => {
    const trip = makeTrip({ reasonTh: '<img src=x onerror="alert(1)">ทางด่วน' });
    const { container } = render(
      <TripResult state={{ status: "ready", trip, policy: makePolicy() }} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByTestId("ai-answer-text")).toHaveTextContent('<img src=x onerror="alert(1)">');
  });

  it("ข้อความที่ระบบซ่อน: บอกว่าซ่อน ทั้งสรุปและเหตุผลรายเส้น และไม่แสดงสรุปที่ถูกซ่อน", () => {
    const base = makePolicy();
    const policy = {
      ...base,
      summaryTh: "สรุปที่มีตัวเลขผิด 999",
      summaryHidden: true,
      candidates: base.candidates.map((c) =>
        c.id === "r2" ? { ...c, reasonTh: undefined, reasonHidden: true } : c,
      ),
    };
    const trip = makeTrip({ reasonTh: "" });
    render(<TripResult state={{ status: "ready", trip, policy }} />);
    const notice = screen.getByTestId("hidden-notice");
    expect(notice).toHaveTextContent("ระบบซ่อนข้อความบางส่วนของ AI");
    expect(notice).toHaveTextContent(
      "สรุปของ AI ถูกซ่อน เพราะมีตัวเลขที่ไม่ตรงกับข้อมูลที่ AI ได้รับ",
    );
    expect(notice).toHaveTextContent(
      "เหตุผลของเส้น r2 ถูกซ่อน เพราะมีตัวเลขที่ไม่ตรงกับข้อมูลที่ AI ได้รับ",
    );
    expect(screen.queryByText(/999/)).toBeNull();
  });

  it("ไม่มีข้อความถูกซ่อน: ไม่แสดงประกาศ", () => {
    render(<TripResult state={{ status: "ready", trip: makeTrip(), policy: makePolicy() }} />);
    expect(screen.queryByTestId("hidden-notice")).toBeNull();
  });

  it("ข้อผิดพลาด: ข้อความไทยและปุ่มลองใหม่", async () => {
    const retry = vi.fn();
    const user = userEvent.setup();
    render(
      <TripResult
        state={{ status: "error", error: new ApiError("RATE_LIMITED", "", 429), retry }}
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("ส่งคำขอถี่เกินไป");
    await user.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(retry).toHaveBeenCalled();
  });

  it("ป้ายสถานะข้อมูล: ใช้ป้ายที่รู้จัก ไม่มีให้เป็นผลประมาณ ไม่ติด LIVE เอง", () => {
    expect(statusLabelOf(["LIVE"])).toBe("LIVE");
    expect(statusLabelOf(["foo", "SIMULATED"])).toBe("SIMULATED");
    expect(statusLabelOf([])).toBe("GENERIC_ASSUMPTION");
  });
});
