import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { QueueLegend } from "../queue-legend";

describe("QueueLegend", () => {
  it("ใช้ตัวเลขคู่กับชื่อและช่วงจำนวนรถทุกระดับ", () => {
    render(<QueueLegend />);
    for (const [level, range] of [
      [0, "0–5 คัน"],
      [1, "6–15 คัน"],
      [2, "16–30 คัน"],
      [3, "31–60 คัน"],
      [4, "มากกว่า 60 คัน"],
    ] as const) {
      const row = screen.getByTestId(`legend-level-${level}`);
      expect(row).toHaveTextContent(`ระดับ ${level}:`);
      expect(row).toHaveTextContent(range);
    }
  });

  it("swatch อ่านสีและลวดลายจาก token และซ่อนจาก screen reader", () => {
    render(<QueueLegend />);
    for (let n = 0; n < 5; n++) {
      const swatch = screen.getByTestId(`legend-swatch-${n}`);
      expect(swatch).toHaveAttribute("aria-hidden", "true");
      expect(swatch.getAttribute("style")).toContain(`--tn-queue-${n}`);
    }
  });

  it("เป็น section ที่มีชื่อ และผ่าน axe", async () => {
    const { container } = render(
      <main>
        <QueueLegend />
      </main>,
    );
    expect(screen.getByRole("region", { name: "คำอธิบายระดับคิว" })).toBeInTheDocument();
    expect(await seriousViolations(container)).toEqual([]);
  });
});
