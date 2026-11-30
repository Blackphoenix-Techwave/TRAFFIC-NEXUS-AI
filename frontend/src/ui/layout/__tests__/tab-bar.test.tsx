import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { TabBar } from "../tab-bar";

function RouterLink({
  href,
  children,
  className,
  ...rest
}: {
  href: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <a data-router-link="true" href={href} className={className} {...rest}>
      {children}
    </a>
  );
}

describe("TabBar", () => {
  it("เป็น nav 'เมนูหลัก' มี 5 ลิงก์ตามลำดับและปลายทางของ A1", () => {
    render(<TabBar pathname="/" />);
    const nav = screen.getByRole("navigation", { name: "เมนูหลัก" });
    const links = Array.from(nav.querySelectorAll("a"));
    expect(links.map((a) => a.textContent)).toEqual([
      "แผนที่",
      "เส้นทาง",
      "แจ้งเหตุ",
      "คาดการณ์",
      "ใกล้ฉัน",
    ]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/",
      "/route",
      "/report",
      "/forecast",
      "/nearby",
    ]);
  });

  it("aria-current=page เฉพาะแท็บของ pathname และ / ไม่ตรงกับหน้าอื่น", () => {
    render(<TabBar pathname="/route" />);
    const current = document.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("เส้นทาง");
    expect(screen.getByRole("link", { name: "แผนที่" })).not.toHaveAttribute("aria-current");
  });

  it("หน้าย่อยและ query ยังนับเป็นแท็บเดิม (/report/detail?step=2 → แจ้งเหตุ)", () => {
    render(<TabBar pathname="/report/detail?step=2" />);
    expect(screen.getByRole("link", { name: "แจ้งเหตุ" })).toHaveAttribute("aria-current", "page");
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it("pathname ที่ไม่ตรงแท็บใดไม่มี aria-current", () => {
    render(<TabBar pathname="/incident/inc-1" />);
    expect(document.querySelectorAll("[aria-current]")).toHaveLength(0);
  });

  it("ปุ่ม + กลางใช้ shadow-fab และไอคอนไม่ถูกอ่าน ชื่อลิงก์คือ 'แจ้งเหตุ'", () => {
    render(<TabBar pathname="/" />);
    const fab = screen.getByTestId("tab-fab");
    expect(fab.className).toContain("shadow-fab");
    expect(fab).toHaveAttribute("aria-hidden", "true");
    expect(fab.closest("a")).toHaveAccessibleName("แจ้งเหตุ");
  });

  it("ใช้ linkComponent ของ router กับทุกแท็บ", () => {
    render(<TabBar pathname="/" linkComponent={RouterLink} />);
    expect(document.querySelectorAll('[data-router-link="true"]')).toHaveLength(5);
  });

  it("ลำดับ Tab ตามลำดับแท็บ", async () => {
    render(<TabBar pathname="/" />);
    const names = ["แผนที่", "เส้นทาง", "แจ้งเหตุ", "คาดการณ์", "ใกล้ฉัน"];
    for (const n of names) {
      await userEvent.tab();
      expect(screen.getByRole("link", { name: n })).toHaveFocus();
    }
  });

  it("ผ่าน axe", async () => {
    const { container } = render(<TabBar pathname="/forecast" />);
    expect(await seriousViolations(container)).toEqual([]);
  });
});
