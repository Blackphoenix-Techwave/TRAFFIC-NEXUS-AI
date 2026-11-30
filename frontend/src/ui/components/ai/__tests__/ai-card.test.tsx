import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { AICard, AiAnswerLog, type AiAnswerData } from "../ai-card";

const AS_OF = "2026-01-01T03:42:00Z";

function answer(over: Partial<AiAnswerData> = {}): AiAnswerData {
  return {
    text: "ถ.สายกลางติดขัดจากรถชน 2 คัน",
    grounded: true,
    assumptions: ["สมมติว่าเลนซ้ายยังปิดอยู่"],
    evidence: ["กล้องแยกอโศกพบรถจอดขวาง"],
    status_label: "SIMULATED",
    as_of: AS_OF,
    ...over,
  };
}

describe("AICard: grounded", () => {
  it("แสดงข้อความคำตอบ ป้ายสถานะ owner หนึ่งป้าย และหลักฐานพับไว้ใน ExplainPanel", () => {
    render(<AICard answer={answer()} />);
    const card = screen.getByTestId("ai-card");
    expect(card).toHaveAttribute("data-state", "default");
    expect(screen.getByTestId("ai-answer-text")).toHaveTextContent("ถ.สายกลางติดขัดจากรถชน 2 คัน");
    expect(card.querySelectorAll('[data-badge-scope="owner"]')).toHaveLength(1);
    expect(screen.getByTestId("explain-panel")).toBeInTheDocument();
    // หลักฐานและข้อสมมติเป็นส่วนของ accordion ที่ปิดไว้
    expect(screen.getByRole("button", { name: "หลักฐาน" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getByRole("button", { name: "ข้อสมมติ" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("เปิดหลักฐานแล้วทุกรายการมีป้ายของตัวเอง (scope item)", () => {
    render(<AICard answer={answer()} />);
    fireEvent.click(screen.getByRole("button", { name: "หลักฐาน" }));
    expect(screen.getByText("กล้องแยกอโศกพบรถจอดขวาง")).toBeInTheDocument();
    expect(
      screen.getByTestId("ai-card").querySelectorAll('[data-badge-scope="item"]').length,
    ).toBeGreaterThan(0);
  });

  it("ไม่มีหลักฐานและข้อสมมติ: ไม่แสดง ExplainPanel", () => {
    render(<AICard answer={answer({ evidence: [], assumptions: [] })} />);
    expect(screen.queryByTestId("explain-panel")).toBeNull();
  });

  it("ข้อความที่มี <script> แสดงเป็นข้อความ ไม่สร้างองค์ประกอบ และบรรทัดใหม่ใช้ pre-line", () => {
    const { container } = render(
      <AICard answer={answer({ text: "บรรทัด 1\n<script>alert(1)</script>" })} />,
    );
    expect(container.querySelector("script")).toBeNull();
    const p = screen.getByTestId("ai-answer-text");
    expect(p.textContent).toContain("<script>alert(1)</script>");
    expect(p.className).toContain("whitespace-pre-line");
  });
});

describe("AICard: insufficient", () => {
  it("grounded เป็นเท็จ: แสดง หลักฐานไม่พอ และไม่แสดงข้อความคำตอบหรือหลักฐาน", () => {
    render(<AICard answer={answer({ grounded: false, text: "คำตอบที่ไม่มีหลักฐาน" })} />);
    expect(screen.getByTestId("ai-card")).toHaveAttribute("data-state", "insufficient");
    expect(screen.getByText("หลักฐานไม่พอ")).toBeInTheDocument();
    expect(screen.queryByText("คำตอบที่ไม่มีหลักฐาน")).toBeNull();
    expect(screen.queryByTestId("ai-answer-text")).toBeNull();
    expect(screen.queryByTestId("explain-panel")).toBeNull();
    // ยังมีป้ายสถานะข้อมูลเสมอ
    expect(screen.getByTestId("status-badge")).toBeInTheDocument();
  });
});

describe("AICard: consent_needed", () => {
  it("ปุ่มดำเนินการต่อ disabled จนกว่าจะติ๊ก แล้วกดเรียก onConsent", () => {
    const onConsent = vi.fn();
    render(<AICard consentNeeded onConsent={onConsent} answer={answer()} />);
    const go = screen.getByRole("button", { name: "ดำเนินการต่อ" });
    expect(go).toBeDisabled();
    expect(screen.queryByTestId("ai-answer-text")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /ฉันยินยอม/ }));
    expect(go).toBeEnabled();
    fireEvent.click(go);
    expect(onConsent).toHaveBeenCalledTimes(1);
  });

  it("เอาเครื่องหมายออก: ปุ่มกลับเป็น disabled", () => {
    render(<AICard consentNeeded />);
    const box = screen.getByRole("checkbox", { name: /ฉันยินยอม/ });
    fireEvent.click(box);
    fireEvent.click(box);
    expect(screen.getByRole("button", { name: "ดำเนินการต่อ" })).toBeDisabled();
  });

  it("อธิบายข้อมูลที่ส่งออก และไม่มีตำแหน่งในคำอธิบาย", () => {
    render(<AICard consentNeeded />);
    expect(screen.getByText(/ไม่มีตำแหน่งของคุณ/)).toBeInTheDocument();
  });
});

describe("AICard: loading", () => {
  it("แสดงสถานะกำลังวิเคราะห์และ [หยุด] ที่เรียก onStop", () => {
    const onStop = vi.fn();
    render(<AICard loading onStop={onStop} />);
    expect(screen.getByRole("status")).toHaveTextContent("AI กำลังวิเคราะห์");
    fireEvent.click(screen.getByRole("button", { name: "หยุด" }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("loading มีผลเหนือคำตอบเดิม: ไม่แสดงข้อความคำตอบระหว่างวิเคราะห์", () => {
    render(<AICard loading answer={answer()} />);
    expect(screen.queryByTestId("ai-answer-text")).toBeNull();
    expect(screen.getByTestId("ai-card")).toHaveAttribute("data-state", "loading");
  });

  it("ไม่มี onStop: ไม่แสดงปุ่มหยุด", () => {
    render(<AICard loading />);
    expect(screen.queryByRole("button", { name: "หยุด" })).toBeNull();
  });

  it("ไม่มีคำตอบและไม่ได้โหลด: ไม่แสดงอะไร", () => {
    const { container } = render(<AICard />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("AiAnswerLog และการเข้าถึง", () => {
  it("เป็น role=log แบบ polite มีชื่อ และครอบการ์ดได้", () => {
    render(
      <AiAnswerLog>
        <AICard answer={answer()} />
      </AiAnswerLog>,
    );
    const log = screen.getByRole("log", { name: "คำตอบจาก AI" });
    expect(log).toHaveAttribute("aria-live", "polite");
    expect(within(log).getByTestId("ai-card")).toBeInTheDocument();
  });

  it("ผ่าน axe ทุกสถานะ", async () => {
    const states = [
      <AICard key="a" answer={answer()} />,
      <AICard key="b" answer={answer({ grounded: false })} />,
      <AICard key="c" consentNeeded />,
      <AICard key="d" loading onStop={() => {}} />,
    ];
    for (const s of states) {
      const { container, unmount } = render(<AiAnswerLog>{s}</AiAnswerLog>);
      expect(await seriousViolations(container)).toEqual([]);
      unmount();
    }
  });
});
