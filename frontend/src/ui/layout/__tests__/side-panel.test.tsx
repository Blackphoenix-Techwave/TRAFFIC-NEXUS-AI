import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { SidePanel, SkipLink } from "../side-panel";

describe("SidePanel", () => {
  it("เป็น complementary ชื่อ 'รายละเอียดสภาพจราจร' กว้าง 400px", () => {
    render(
      <SidePanel>
        <h2>เหตุการณ์</h2>
      </SidePanel>,
    );
    const panel = screen.getByRole("complementary", { name: "รายละเอียดสภาพจราจร" });
    expect(panel.className).toContain("w-[400px]");
    expect(panel.className).toContain("shrink-0");
    expect(panel).toHaveTextContent("เหตุการณ์");
  });

  it("ส่ง label ของตัวเองได้", () => {
    render(<SidePanel label="รายการกล้อง">x</SidePanel>);
    expect(screen.getByRole("complementary", { name: "รายการกล้อง" })).toBeInTheDocument();
  });

  it("ค่าเริ่มต้นไม่มีลิงก์ข้าม (ลิงก์ข้ามหลักอยู่ต้นหน้าของ DesktopLayout)", () => {
    render(<SidePanel>x</SidePanel>);
    expect(screen.queryByRole("link", { name: "ข้ามไปเนื้อหาหลัก" })).not.toBeInTheDocument();
  });

  it("skipLink: ลิงก์ 'ข้ามไปเนื้อหาหลัก' ชี้ #main และเป็นรายการโฟกัสแรกในแผง", async () => {
    render(
      <SidePanel skipLink>
        <button type="button">ปิด</button>
      </SidePanel>,
    );
    const skip = screen.getByRole("link", { name: "ข้ามไปเนื้อหาหลัก" });
    expect(skip).toHaveAttribute("href", "#main");
    await userEvent.tab();
    expect(skip).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "ปิด" })).toHaveFocus();
  });

  it("SkipLink ซ่อนด้วย sr-only จนได้โฟกัส และเปลี่ยนเป้าหมายได้", () => {
    render(<SkipLink targetId="content" />);
    const skip = screen.getByRole("link", { name: "ข้ามไปเนื้อหาหลัก" });
    expect(skip).toHaveAttribute("href", "#content");
    expect(skip.className).toContain("sr-only");
    expect(skip.className).toContain("focus:not-sr-only");
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <SidePanel skipLink>
        <h2>เหตุการณ์รอบตัวคุณ · 2 กม.</h2>
      </SidePanel>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
