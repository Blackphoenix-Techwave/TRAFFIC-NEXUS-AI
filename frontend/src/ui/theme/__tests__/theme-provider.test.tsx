import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useTheme } from "next-themes";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, THEME_STORAGE_KEY } from "../theme-provider";

function Switcher() {
  const { theme, setTheme } = useTheme();
  return (
    <>
      <p data-testid="theme">{theme}</p>
      <button type="button" onClick={() => setTheme("dark")}>
        มืด
      </button>
      <button type="button" onClick={() => setTheme("light")}>
        สว่าง
      </button>
    </>
  );
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.className = "";
});
afterEach(() => vi.restoreAllMocks());

describe("ThemeProvider", () => {
  it("ค่าเริ่มต้นเป็นสว่างและไม่มี class dark", () => {
    render(
      <ThemeProvider>
        <Switcher />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("สลับเป็นมืดแล้ว html มี class dark และสลับกลับได้", async () => {
    render(
      <ThemeProvider>
        <Switcher />
      </ThemeProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "มืด" }));
    expect(document.documentElement).toHaveClass("dark");
    await userEvent.click(screen.getByRole("button", { name: "สว่าง" }));
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("เขียน localStorage เฉพาะคีย์ tn-theme", async () => {
    const spy = vi.spyOn(Storage.prototype, "setItem");
    render(
      <ThemeProvider>
        <Switcher />
      </ThemeProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "มืด" }));
    const keys = new Set(spy.mock.calls.map((c) => c[0]));
    expect([...keys]).toEqual([THEME_STORAGE_KEY]);
    expect(THEME_STORAGE_KEY).toBe("tn-theme");
    expect(window.localStorage.getItem("tn-theme")).toBe("dark");
  });

  it("อ่านค่าที่บันทึกไว้ตอนเริ่ม", () => {
    window.localStorage.setItem("tn-theme", "dark");
    render(
      <ThemeProvider>
        <Switcher />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
  });

  it("ไม่ใช้ธีมของระบบเมื่อไม่มีค่าที่บันทึก", async () => {
    const mm = vi.spyOn(window, "matchMedia").mockImplementation(
      (q: string) =>
        ({
          matches: q.includes("dark"),
          media: q,
          addEventListener() {},
          removeEventListener() {},
          addListener() {},
          removeListener() {},
        }) as unknown as MediaQueryList,
    );
    await act(async () => {
      render(
        <ThemeProvider>
          <Switcher />
        </ThemeProvider>,
      );
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("light");
    mm.mockRestore();
  });
});
