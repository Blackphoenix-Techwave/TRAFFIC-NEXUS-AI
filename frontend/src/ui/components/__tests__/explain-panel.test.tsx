import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { ExplainPanel, type ExplainSection } from "../explain-panel";

const SECTIONS: ExplainSection[] = [
  {
    title: "ปัจจัยของเส้นทาง",
    items: [
      {
        text: "เหตุอุบัติเหตุเพิ่มเวลา 4 นาที",
        statusLabel: "LIVE",
        asOf: "2026-01-01T03:00:00Z",
        source: "iTIC",
      },
      { text: "ฝนตกเล็กน้อย", statusLabel: "GENERIC_ASSUMPTION", asOf: "2026-01-01T03:00:00Z" },
    ],
  },
  {
    title: "สูตรคะแนน",
    items: [
      { text: "เวลา = ระยะ / ความเร็ว", statusLabel: "SIMULATED", asOf: "2026-01-01T03:00:00Z" },
    ],
  },
];

describe("ExplainPanel", () => {
  it("ปิดไว้เป็นค่าเริ่มต้น", () => {
    render(<ExplainPanel sections={SECTIONS} />);
    for (const btn of screen.getAllByRole("button"))
      expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("ฝนตกเล็กน้อย")).not.toBeInTheDocument();
  });

  it("เปิดแล้วทุกรายการมีป้ายสถานะข้อมูลของตัวเอง (scope row)", () => {
    render(<ExplainPanel sections={SECTIONS} />);
    fireEvent.click(screen.getByRole("button", { name: "ปัจจัยของเส้นทาง" }));
    const badges = screen.getAllByTestId("status-badge");
    expect(badges).toHaveLength(2);
    expect(badges[0]).toHaveAttribute("data-status", "LIVE");
    expect(badges[1]).toHaveAttribute("data-status", "GENERIC_ASSUMPTION");
    for (const b of badges) expect(b).toHaveAttribute("data-badge-scope", "item");
  });

  it("เปิดหลายหัวข้อพร้อมกันได้", () => {
    render(<ExplainPanel sections={SECTIONS} />);
    fireEvent.click(screen.getByRole("button", { name: "ปัจจัยของเส้นทาง" }));
    fireEvent.click(screen.getByRole("button", { name: "สูตรคะแนน" }));
    expect(screen.getAllByTestId("explain-item")).toHaveLength(3);
  });

  it("ไม่มีหัวข้อไม่เรนเดอร์อะไร", () => {
    const { container } = render(<ExplainPanel sections={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("ข้อความที่มี <script> แสดงเป็นข้อความธรรมดา", () => {
    render(
      <ExplainPanel
        sections={[
          {
            title: "ที่มา",
            items: [
              { text: "<script>x()</script>", statusLabel: "LIVE", asOf: "2026-01-01T03:00:00Z" },
            ],
          },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "ที่มา" }));
    expect(screen.getByText("<script>x()</script>")).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });

  it("ผ่าน axe ทั้งปิดและเปิด", async () => {
    const { container } = render(
      <main>
        <ExplainPanel sections={SECTIONS} />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "ปัจจัยของเส้นทาง" }));
    expect(await seriousViolations(container)).toEqual([]);
  });
});
