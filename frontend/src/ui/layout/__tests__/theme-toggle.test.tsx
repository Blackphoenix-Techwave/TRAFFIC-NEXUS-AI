import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { ThemeProvider } from "@/ui/theme/theme-provider";
import { ThemeToggle } from "../theme-toggle";

// ล้างก่อนทุกเทสต์ (ไม่ใช่หลัง): cleanup ของ RTL ถอดคอมโพเนนต์หลัง afterEach ของไฟล์นี้ และ next-themes อาจเขียนค่ากลับตอนถอด
beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ThemeToggle", () => {
  it("ธีมสว่าง: ชื่อปุ่มบอกว่าจะเปลี่ยนเป็นโหมดมืด", async () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    expect(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" })).toBeInTheDocument();
  });

  it("กดแล้วชื่อเปลี่ยนเป็น 'เปลี่ยนเป็นโหมดสว่าง' และ <html> มีคลาส dark", async () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" }));
    expect(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดสว่าง" })).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
  });

  it("กดสองครั้งกลับเป็นโหมดสว่าง", async () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" }));
    await userEvent.click(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดสว่าง" }));
    expect(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" })).toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("showText แสดงข้อความ 'โหมดมืด' ต่อท้ายไอคอน ส่วนชื่อปุ่มยังเป็นคำสั่ง", async () => {
    render(
      <ThemeProvider>
        <ThemeToggle showText />
      </ThemeProvider>,
    );
    const btn = await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" });
    expect(btn).toHaveTextContent("โหมดมืด");
  });

  it("เขียน localStorage เฉพาะคีย์ tn-theme", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" }));
    const keys = new Set(set.mock.calls.map((c) => c[0]));
    expect(keys).toEqual(new Set(["tn-theme"]));
  });

  it("ผ่าน axe ทั้งสองธีม", async () => {
    const { container } = render(
      <ThemeProvider>
        <ThemeToggle showText />
      </ThemeProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดมืด" }));
    await screen.findByRole("button", { name: "เปลี่ยนเป็นโหมดสว่าง" });
    expect(await seriousViolations(container)).toEqual([]);
  });
});
