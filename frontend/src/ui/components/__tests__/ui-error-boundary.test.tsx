import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { seriousViolations } from "@/test/helpers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UI_ERROR_CODES } from "@/ui/lib/errors";
import { UiErrorBoundary } from "../ui-error-boundary";

let shouldThrow = true;
function Bomb() {
  if (shouldThrow) throw new Error("secret-message-with-stack");
  return <p>ปกติ</p>;
}

afterEach(() => {
  shouldThrow = true;
  vi.restoreAllMocks();
});

function spyLog() {
  return vi.spyOn(console, "error").mockImplementation(() => {});
}
function codeCalls(spy: ReturnType<typeof spyLog>) {
  return spy.mock.calls.filter((c) => typeof c[0] === "object" && c[0] !== null && "code" in c[0]);
}

describe("UiErrorBoundary", () => {
  it("แสดง Alert role=alert พร้อมรหัสข้อผิดพลาดและปุ่มลองใหม่", () => {
    spyLog();
    render(
      <UiErrorBoundary component="CameraTile" code={UI_ERROR_CODES.camera}>
        <Bomb />
      </UiErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("E-UI-CAMERA-01");
    expect(screen.getByRole("button", { name: "ลองใหม่" })).toBeInTheDocument();
  });

  it("log ครั้งเดียวด้วย { code, component } เท่านั้น ไม่มีข้อความ error", () => {
    const spy = spyLog();
    render(
      <UiErrorBoundary component="CameraTile" code={UI_ERROR_CODES.camera}>
        <Bomb />
      </UiErrorBoundary>,
    );
    const calls = codeCalls(spy);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([{ code: "E-UI-CAMERA-01", component: "CameraTile" }]);
    expect(JSON.stringify(calls)).not.toContain("secret-message");
  });

  it("ไม่ระบุ code ใช้ E-UI-UNKNOWN", () => {
    const spy = spyLog();
    render(
      <UiErrorBoundary component="X">
        <Bomb />
      </UiErrorBoundary>,
    );
    expect(codeCalls(spy)[0]).toEqual([{ code: "E-UI-UNKNOWN", component: "X" }]);
  });

  it("ไม่เรียก fetch", () => {
    spyLog();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(
      <UiErrorBoundary component="X">
        <Bomb />
      </UiErrorBoundary>,
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("กดลองใหม่แล้วเรนเดอร์ลูกอีกครั้งและเรียก onRetry", async () => {
    spyLog();
    const onRetry = vi.fn();
    render(
      <UiErrorBoundary component="X" onRetry={onRetry}>
        <Bomb />
      </UiErrorBoundary>,
    );
    shouldThrow = false;
    await userEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByText("ปกติ")).toBeInTheDocument();
  });

  it("exhausted: ปุ่มเป็นรีโหลดหน้าและเรียก location.reload", async () => {
    spyLog();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    render(
      <UiErrorBoundary component="X" exhausted>
        <Bomb />
      </UiErrorBoundary>,
    );
    await userEvent.click(screen.getByRole("button", { name: "รีโหลดหน้า" }));
    expect(reload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("ไม่มี axe violation", async () => {
    spyLog();
    const { container } = render(
      <UiErrorBoundary component="X" code={UI_ERROR_CODES.table}>
        <Bomb />
      </UiErrorBoundary>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });

  it("ไม่มี error แสดงลูกตามปกติ", () => {
    shouldThrow = false;
    render(
      <UiErrorBoundary component="X">
        <Bomb />
      </UiErrorBoundary>,
    );
    expect(screen.getByText("ปกติ")).toBeInTheDocument();
  });
});
