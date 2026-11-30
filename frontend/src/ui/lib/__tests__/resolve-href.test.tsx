import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppLink } from "../app-link";
import { resolveHref } from "../resolve-href";

describe("resolveHref", () => {
  it("รับ path ภายในแอปและ https ภายนอก", () => {
    expect(resolveHref("/route?depart=custom")).toEqual({
      href: "/route?depart=custom",
      external: false,
    });
    expect(resolveHref("https://example.test/a")).toEqual({
      href: "https://example.test/a",
      external: true,
    });
  });

  it.each([
    "",
    "//evil.test/x",
    "javascript:alert(1)",
    "http://example.test/",
    "https://user:pass@example.test/",
    "/a b",
    "/a\\b",
    "/a\nb",
    "data:text/html,x",
  ])("ปฏิเสธ %j", (raw) => {
    expect(resolveHref(raw)).toBeNull();
  });

  it("ปฏิเสธค่าที่ไม่ใช่สตริง", () => {
    expect(resolveHref(undefined)).toBeNull();
    expect(resolveHref(null)).toBeNull();
  });
});

describe("AppLink", () => {
  it("ลิงก์ภายนอกเปิดแท็บใหม่แบบ noopener noreferrer", () => {
    render(<AppLink href="https://example.test/x">ไป</AppLink>);
    const a = screen.getByRole("link", { name: "ไป" });
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("ลิงก์ภายในใช้ linkComponent ที่ส่งมา", () => {
    const Custom = ({ href, children }: { href: string; children?: React.ReactNode }) => (
      <a href={href} data-router="1">
        {children}
      </a>
    );
    render(
      <AppLink href="/me" linkComponent={Custom}>
        ของฉัน
      </AppLink>,
    );
    expect(screen.getByRole("link", { name: "ของฉัน" })).toHaveAttribute("data-router", "1");
  });

  it("href ไม่ปลอดภัยแสดงเป็นข้อความ ไม่เป็นลิงก์", () => {
    render(<AppLink href="javascript:alert(1)">ข้อความ</AppLink>);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("ข้อความ")).toHaveAttribute("data-unsafe-link", "true");
  });
});
