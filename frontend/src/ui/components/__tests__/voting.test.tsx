import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import {
  IncidentCard,
  LocationRow,
  QuickVerify,
  ReportTypeTile,
  SafetyStatus,
  SuccessPanel,
  Summary,
  VoteBar,
} from "../voting";

const AS_OF = "2026-01-01T03:42:00Z";

describe("VoteBar", () => {
  it("ปุ่มมีชื่อเต็มและ aria-pressed ตามคะแนนที่ผู้ใช้เลือก", () => {
    render(<VoteBar subject="รถเสีย" yes={5} no={0} myVote="yes" onVote={() => {}} />);
    expect(screen.getByTestId("vote-counts")).toHaveTextContent("● ยังอยู่ 5 ■ ไม่มีแล้ว 0");
    expect(screen.getByRole("button", { name: "ยืนยันว่า รถเสีย ยังอยู่" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "ยืนยันว่า รถเสีย ไม่มีแล้ว" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("กดแล้วเรียก onVote ด้วยค่าที่ถูกต้อง และ disabled กดไม่ได้", () => {
    const onVote = vi.fn();
    const { rerender } = render(<VoteBar subject="x" yes={1} no={1} onVote={onVote} />);
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันว่า x ไม่มีแล้ว" }));
    expect(onVote).toHaveBeenCalledWith("no");
    rerender(<VoteBar subject="x" yes={1} no={1} onVote={onVote} disabled />);
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันว่า x ยังอยู่" }));
    expect(onVote).toHaveBeenCalledTimes(1);
  });
});

describe("QuickVerify", () => {
  const base = {
    title: "น้ำท่วม ซ.สายใต้ 5",
    distance: "180 ม.",
    statusLabel: "DEMO_DATA" as const,
    asOf: AS_OF,
  };

  it("ask: มีหัวข้อคำถามและปุ่มโหวตสองปุ่ม", () => {
    render(<QuickVerify {...base} note="อีก 1 คนก็ยืนยันได้" />);
    expect(
      screen.getByRole("heading", { name: "คุณอยู่ใกล้ น้ำท่วม ซ.สายใต้ 5 (180 ม.) — ยังมีอยู่ไหม?" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "● ยังอยู่" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "■ ไม่มีแล้ว" })).toBeInTheDocument();
    expect(screen.getByText("อีก 1 คนก็ยืนยันได้")).toBeInTheDocument();
  });

  it("ask → thanks (role=status) โดยไม่เปลี่ยนหน้า แล้วเลิกทำกลับมา ask", () => {
    const onVote = vi.fn();
    const onUndo = vi.fn();
    render(<QuickVerify {...base} onVote={onVote} onUndo={onUndo} />);
    fireEvent.click(screen.getByRole("button", { name: "● ยังอยู่" }));
    expect(onVote).toHaveBeenCalledWith("yes");
    expect(screen.getByRole("status")).toHaveTextContent("ขอบคุณที่ช่วยยืนยัน");
    fireEvent.click(screen.getByRole("button", { name: "เลิกทำ" }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "■ ไม่มีแล้ว" })).toBeInTheDocument();
  });

  it("โหวตไม่มีแล้วส่งค่า no และมีป้ายข้อมูล owner หนึ่งป้ายใน ask", () => {
    const onVote = vi.fn();
    const { container } = render(<QuickVerify {...base} onVote={onVote} />);
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "■ ไม่มีแล้ว" }));
    expect(onVote).toHaveBeenCalledWith("no");
  });
});

describe("IncidentCard / Summary", () => {
  const card = {
    title: "สัญญาณไฟจราจรดับ",
    meta: "แยก J-8 · ห่าง 900 ม.",
    status: "maybe" as const,
    statusText: "อาจคลี่คลายแล้ว",
    reported: "1 ชม.ที่แล้ว",
    lastVerified: "8 นาทีที่แล้ว",
    yes: 2,
    no: 3,
    statusLabel: "DEMO_DATA" as const,
    asOf: AS_OF,
  };

  it("แสดงสถานะการยืนยัน ป้ายข้อมูล owner หนึ่งป้าย และเวลาที่รายงาน", () => {
    const { container } = render(<IncidentCard {...card} />);
    expect(screen.getByRole("article", { name: "สัญญาณไฟจราจรดับ" })).toBeInTheDocument();
    expect(container).toHaveTextContent("รายงานเมื่อ 1 ชม.ที่แล้ว · ยืนยันล่าสุด 8 นาทีที่แล้ว");
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    expect(screen.getByText("อาจคลี่คลายแล้ว")).toBeInTheDocument();
  });

  it("onVote ถูกเรียกจากปุ่มในการ์ด และ voteHint แทนปุ่มโหวต", () => {
    const onVote = vi.fn();
    const { rerender } = render(<IncidentCard {...card} onVote={onVote} />);
    fireEvent.click(screen.getByRole("button", { name: "ยืนยันว่า สัญญาณไฟจราจรดับ ยังอยู่" }));
    expect(onVote).toHaveBeenCalledWith("yes");
    rerender(<IncidentCard {...card} voteHint="คุณอยู่ไกลเกิน 1 กม." />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("คุณอยู่ไกลเกิน 1 กม.")).toBeInTheDocument();
  });

  it("Summary มีป้ายข้อมูล owner และแสดงสถานะการยืนยัน", () => {
    const { container } = render(
      <Summary
        title="อุบัติเหตุ"
        meta="450 ม."
        status="verified"
        statusText="ยืนยันแล้ว"
        statusLabel="LIVE"
        asOf={AS_OF}
      />,
    );
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    expect(screen.getByText("ยืนยันแล้ว")).toBeInTheDocument();
  });
});

describe("ฟอร์มรายงาน", () => {
  it("ReportTypeTile: แตะครั้งเดียวส่งชนิดที่เลือก สูง ≥ 112px", () => {
    const onSend = vi.fn();
    render(<ReportTypeTile type="flood" label="น้ำท่วม" onSend={onSend} />);
    const btn = screen.getByRole("button", { name: "น้ำท่วม" });
    fireEvent.click(btn);
    expect(onSend).toHaveBeenCalledWith("flood");
    expect(btn.className).toContain("min-h-28");
  });

  it("SuccessPanel เป็น role=status และมีปุ่มเลิกทำเมื่อรับ onUndo", () => {
    const onUndo = vi.fn();
    const { rerender } = render(<SuccessPanel label="ส่งแล้ว" onUndo={onUndo} />);
    expect(screen.getByRole("status")).toHaveTextContent("ส่งแล้ว");
    fireEvent.click(screen.getByRole("button", { name: "เลิกทำ" }));
    expect(onUndo).toHaveBeenCalled();
    rerender(<SuccessPanel label="ส่งแล้ว" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("SafetyStatus: ปลอดภัย กับคำเตือน ใช้สัญลักษณ์คู่ข้อความ", () => {
    const { rerender } = render(<SafetyStatus safe />);
    expect(screen.getByRole("note")).toHaveTextContent("✓ รถหยุดนิ่ง — แจ้งได้ปลอดภัย");
    rerender(<SafetyStatus safe={false} />);
    expect(screen.getByRole("note")).toHaveTextContent("▲ ห้ามใช้โทรศัพท์ขณะขับรถ");
  });

  it("LocationRow แสดงชื่อและความแม่นยำเป็นข้อความ และเรียก onChange", () => {
    const onChange = vi.fn();
    render(<LocationRow place="ถนน R-03 ขาออก" accuracy="±30 ม." onChange={onChange} />);
    expect(screen.getByText("ตำแหน่งปัจจุบัน (ความแม่นยำ ±30 ม.)")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "เปลี่ยน" }));
    expect(onChange).toHaveBeenCalled();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <ReportTypeTile type="accident" label="อุบัติเหตุ" onSend={() => {}} />
        <SafetyStatus safe />
        <LocationRow place="x" />
        <SuccessPanel label="ส่งแล้ว" onUndo={() => {}} />
        <VoteBar subject="s" yes={1} no={0} onVote={() => {}} />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
