import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StatusLabel } from "@/api/types";
import { seriousViolations } from "@/test/helpers";
import { DataStatusBadge, dataStatusState } from "../data-status-badge";

const AS_OF = "2026-01-01T03:42:00Z"; // 10:42 เวลาไทย

afterEach(() => {
  vi.useRealTimers();
});

describe("DataStatusBadge", () => {
  it.each([
    ["SIMULATED", "ผลจำลอง"],
    ["DEMO_DATA", "ข้อมูลตัวอย่าง"],
    ["GENERIC_ASSUMPTION", "ค่าสมมติ"],
    ["LIVE", "ข้อมูลสด"],
    ["VERIFIED", "ยืนยันแล้ว"],
  ] as [StatusLabel, string][])("ชนิด %s แสดงข้อความไทย สัญลักษณ์ และเวลา", (kind, text) => {
    vi.setSystemTime(new Date(AS_OF));
    render(<DataStatusBadge kind={kind} asOf={AS_OF} />);
    const badge = screen.getByTestId("status-badge");
    expect(badge).toHaveTextContent(text);
    expect(badge).toHaveAttribute("data-status", kind);
    expect(badge).toHaveAttribute("data-state", "fresh");
    expect(screen.getByTestId("status-as-of")).toHaveTextContent("ข้อมูล ณ");
    expect(badge.getAttribute("aria-label")).toBe(`${text} เวลา 10:42 น.`);
  });

  it("LIVE ที่อายุเกินเกณฑ์เป็น stale พร้อมข้อความ 'เก่า' และ aria-label บอกสถานะ", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T03:50:00Z"));
    render(<DataStatusBadge kind="LIVE" asOf={AS_OF} />);
    const badge = screen.getByTestId("status-badge");
    expect(badge).toHaveAttribute("data-state", "stale");
    expect(screen.getByTestId("status-stale")).toHaveTextContent("เก่า");
    expect(badge.getAttribute("aria-label")).toContain("เก่า");
  });

  it("เกณฑ์ staleAfterSec ปรับได้ และ SIMULATED ไม่เป็น stale ไม่ว่าอายุเท่าใด", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T03:50:00Z"));
    const { rerender } = render(
      <DataStatusBadge kind="VERIFIED" asOf={AS_OF} staleAfterSec={3600} />,
    );
    expect(screen.getByTestId("status-badge")).toHaveAttribute("data-state", "fresh");
    rerender(<DataStatusBadge kind="SIMULATED" asOf={AS_OF} />);
    expect(screen.getByTestId("status-badge")).toHaveAttribute("data-state", "fresh");
  });

  it("เวลาแปลงไม่ได้แสดง 'เวลาข้อมูลไม่ทราบ' ไม่ซ่อนเงียบ ๆ", () => {
    render(<DataStatusBadge kind="DEMO_DATA" asOf="not-a-date" />);
    expect(screen.getByTestId("status-badge")).toHaveTextContent("เวลาข้อมูลไม่ทราบ");
    expect(screen.queryByTestId("status-as-of")).not.toBeInTheDocument();
    expect(screen.getByTestId("status-badge").getAttribute("aria-label")).toContain(
      "เวลาข้อมูลไม่ทราบ",
    );
  });

  it("kind นอกสัญญาแสดงป้ายเตือน 'ไม่ทราบสถานะข้อมูล' ไม่เลือกค่าอื่นแทน", () => {
    render(<DataStatusBadge kind={"BOGUS" as StatusLabel} asOf={AS_OF} />);
    const badge = screen.getByTestId("status-badge");
    expect(badge).toHaveTextContent("ไม่ทราบสถานะข้อมูล");
    expect(badge).toHaveAttribute("data-state", "unknown");
    expect(badge).toHaveAttribute("data-status", "UNKNOWN");
  });

  it("มีตัวย่อสำหรับมือถือกับเวลา เช่น SIM 10:42 และบอกขอบเขตป้าย", () => {
    render(<DataStatusBadge kind="SIMULATED" asOf={AS_OF} badgeScope="row" size="sm" />);
    const badge = screen.getByTestId("status-badge");
    expect(badge).toHaveTextContent("SIM 10:42");
    expect(badge).toHaveAttribute("data-badge-scope", "row");
  });

  it("แหล่งข้อมูลอยู่ใน aria-label", () => {
    render(<DataStatusBadge kind="LIVE" asOf={AS_OF} source="iTIC" />);
    expect(screen.getByTestId("status-badge").getAttribute("aria-label")).toContain("iTIC");
  });

  it("ผ่าน axe ทุกชนิดรวมสถานะ unknown", async () => {
    const kinds: StatusLabel[] = [
      "SIMULATED",
      "DEMO_DATA",
      "GENERIC_ASSUMPTION",
      "LIVE",
      "VERIFIED",
    ];
    const { container } = render(
      <main>
        {kinds.map((k) => (
          <DataStatusBadge key={k} kind={k} asOf={AS_OF} />
        ))}
        <DataStatusBadge kind={"BOGUS" as StatusLabel} asOf="x" />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("dataStatusState", () => {
  it("แยก fresh, stale, unknown ตาม W3", () => {
    const now = new Date("2026-01-01T03:50:00Z").getTime();
    expect(dataStatusState("LIVE", AS_OF, 300, now)).toBe("stale");
    expect(dataStatusState("LIVE", "2026-01-01T03:49:00Z", 300, now)).toBe("fresh");
    expect(dataStatusState("SIMULATED", AS_OF, 300, now)).toBe("fresh");
    expect(dataStatusState("constructor", AS_OF, 300, now)).toBe("unknown");
  });
});
