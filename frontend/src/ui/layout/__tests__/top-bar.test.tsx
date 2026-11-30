import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { ThemeProvider } from "@/ui/theme/theme-provider";
import { TopBar } from "../top-bar";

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

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.className = "";
});

describe("TopBar", () => {
  it("เป็น banner มีชื่อแอปเป็นย่อหน้า (ไม่ใช่ heading) ตาม P1", () => {
    render(<TopBar pathname="/" />);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByText("Traffic Nexus").tagName).toBe("P");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it("nav 'เมนูหลัก' มี 4 ลิงก์ ชื่อและปลายทางตาม P1", () => {
    render(<TopBar pathname="/" />);
    const nav = screen.getByRole("navigation", { name: "เมนูหลัก" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual([
      "แผนที่",
      "เส้นทาง · ออกตอนไหนดี",
      "คาดการณ์ผลกระทบ",
      "ใกล้ฉัน",
    ]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/",
      "/route",
      "/forecast",
      "/nearby",
    ]);
  });

  it("ปุ่ม '+ แจ้งเหตุ' ไป /report/detail และปุ่มธีมมีข้อความ 'โหมดมืด'", () => {
    render(<TopBar pathname="/" />);
    expect(screen.getByRole("link", { name: "+ แจ้งเหตุ" })).toHaveAttribute(
      "href",
      "/report/detail",
    );
    const theme = screen.getByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" });
    expect(theme).toHaveTextContent("โหมดมืด");
  });

  it("aria-current ตาม pathname เฉพาะลิงก์เมนูที่ตรง", () => {
    render(<TopBar pathname="/forecast" />);
    const current = document.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent("คาดการณ์ผลกระทบ");
  });

  it("อยู่หน้า /report/detail: ปุ่มแจ้งเหตุมี aria-current และไม่มีลิงก์เมนูใดมี", () => {
    render(<TopBar pathname="/report/detail" />);
    expect(screen.getByRole("link", { name: "+ แจ้งเหตุ" })).toHaveAttribute("aria-current", "page");
    const nav = screen.getByRole("navigation", { name: "เมนูหลัก" });
    expect(nav.querySelectorAll("[aria-current]")).toHaveLength(0);
  });

  it("ใช้ linkComponent ของ router กับ 5 ลิงก์", () => {
    render(<TopBar pathname="/" linkComponent={RouterLink} />);
    expect(document.querySelectorAll('[data-router-link="true"]')).toHaveLength(5);
  });

  it("ลำดับ Tab: ลิงก์เมนู 4 ตัว → แจ้งเหตุ → ปุ่มธีม และปุ่มธีมสลับเป็น 'โหมดสว่าง'", async () => {
    render(
      <ThemeProvider>
        <TopBar pathname="/" />
      </ThemeProvider>,
    );
    for (const name of ["แผนที่", "เส้นทาง · ออกตอนไหนดี", "คาดการณ์ผลกระทบ", "ใกล้ฉัน", "+ แจ้งเหตุ"]) {
      await userEvent.tab();
      expect(screen.getByRole("link", { name })).toHaveFocus();
    }
    await userEvent.tab();
    expect(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" })).toHaveFocus();
    await userEvent.keyboard(" ");
    const toggled = await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดสว่าง" });
    expect(toggled).toHaveTextContent("โหมดสว่าง");
  });

  it("ผ่าน axe", async () => {
    const { container } = render(<TopBar pathname="/route" />);
    expect(await seriousViolations(container)).toEqual([]);
  });
});
