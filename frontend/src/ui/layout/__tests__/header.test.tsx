import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { ThemeProvider } from "@/ui/theme/theme-provider";
import { Header } from "../header";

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

describe("Header", () => {
  it("เป็น banner มี h1 'Traffic Nexus' และลิงก์ตาม accessibility tree ของ A1", () => {
    render(<Header pathname="/" unreadCount={2} />);
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Traffic Nexus" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "การแจ้งเตือน มี 2 รายการใหม่" })).toHaveAttribute(
      "href",
      "/notifications",
    );
    expect(screen.getByRole("link", { name: "ของฉัน" })).toHaveAttribute("href", "/me");
    expect(screen.getByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" })).toBeInTheDocument();
  });

  it("ไม่มีการแจ้งเตือนใหม่: ชื่อลิงก์ไม่บอกจำนวนและไม่มีจุด", () => {
    render(<Header pathname="/" />);
    expect(screen.getByRole("link", { name: "การแจ้งเตือน" })).toBeInTheDocument();
    expect(screen.queryByTestId("unread-dot")).not.toBeInTheDocument();
  });

  it("unreadCount ที่ไม่ใช่จำนวนบวก (ติดลบ, NaN) ถือเป็น 0", () => {
    const { rerender } = render(<Header pathname="/" unreadCount={-3} />);
    expect(screen.getByRole("link", { name: "การแจ้งเตือน" })).toBeInTheDocument();
    rerender(<Header pathname="/" unreadCount={Number.NaN} />);
    expect(screen.getByRole("link", { name: "การแจ้งเตือน" })).toBeInTheDocument();
  });

  it("ใช้ title ที่ส่งมาเป็น h1 และมีลิงก์กลับเมื่อมี backHref", () => {
    render(<Header pathname="/route" title="เส้นทาง" backHref="/" />);
    expect(screen.getByRole("heading", { level: 1, name: "เส้นทาง" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "กลับ" })).toHaveAttribute("href", "/");
  });

  it("ไม่มี backHref ไม่แสดงลิงก์กลับ", () => {
    render(<Header pathname="/" />);
    expect(screen.queryByRole("link", { name: "กลับ" })).not.toBeInTheDocument();
  });

  it("aria-current ตาม pathname: /notifications และ /me", () => {
    const { rerender } = render(<Header pathname="/notifications" />);
    expect(screen.getByRole("link", { name: "การแจ้งเตือน" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "ของฉัน" })).not.toHaveAttribute("aria-current");
    rerender(<Header pathname="/me" />);
    expect(screen.getByRole("link", { name: "ของฉัน" })).toHaveAttribute("aria-current", "page");
  });

  it("ใช้ linkComponent ของ router กับลิงก์ทั้งหมด", () => {
    render(<Header pathname="/" backHref="/" linkComponent={RouterLink} />);
    expect(document.querySelectorAll('[data-router-link="true"]')).toHaveLength(3);
  });

  it("ปุ่มธีมเปลี่ยนชื่อตามธีมเมื่อกด และลำดับ Tab คือกลับ → กระดิ่ง → ของฉัน → ธีม", async () => {
    render(
      <ThemeProvider>
        <Header pathname="/" backHref="/" />
      </ThemeProvider>,
    );
    for (const name of ["กลับ", "การแจ้งเตือน", "ของฉัน"]) {
      await userEvent.tab();
      expect(screen.getByRole("link", { name })).toHaveFocus();
    }
    await userEvent.tab();
    const toggle = await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" });
    expect(toggle).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดสว่าง" })).toBeInTheDocument();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(<Header pathname="/" unreadCount={2} backHref="/" />);
    expect(await seriousViolations(container)).toEqual([]);
  });
});
