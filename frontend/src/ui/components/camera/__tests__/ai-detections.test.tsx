import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { AIDetections } from "../ai-detections";

describe("AIDetections", () => {
  it("แสดงหัวข้อพร้อมเวลาและรายการเรียงตามที่ส่งมา", () => {
    render(<AIDetections time="14:32" items={["รถจอดขวาง 2 คัน", "นับรถได้ราว 14 คัน/นาที"]} />);
    expect(screen.getByRole("region", { name: "AI ตรวจพบในวิดีโอ · 14:32" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "AI ตรวจพบในวิดีโอ · 14:32" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "รถจอดขวาง 2 คัน",
      "นับรถได้ราว 14 คัน/นาที",
    ]);
  });

  it("ไม่มีเวลา: หัวข้อไม่มีส่วนเวลา", () => {
    render(<AIDetections items={["x"]} />);
    expect(screen.getByRole("heading")).toHaveTextContent(/^AI ตรวจพบในวิดีโอ$/);
  });

  it("รายการที่ประกาศแบบ polite", () => {
    render(<AIDetections items={["x"]} />);
    expect(screen.getByRole("list")).toHaveAttribute("aria-live", "polite");
  });

  it("ไม่มีรายการ: ไม่แสดงอะไร", () => {
    const { container } = render(<AIDetections items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("ข้อความที่มี <script> แสดงเป็นข้อความ ไม่ถูกสร้างเป็นองค์ประกอบ", () => {
    const { container } = render(<AIDetections items={["<script>alert(1)</script>"]} />);
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(<AIDetections time="14:32" items={["a", "b"]} />);
    expect(await seriousViolations(container)).toEqual([]);
  });
});
