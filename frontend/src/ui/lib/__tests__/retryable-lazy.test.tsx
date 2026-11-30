import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Component, Suspense, useMemo, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { MAX_LAZY_RETRIES, retryableLazy } from "../retryable-lazy";

class Catch extends Component<{ onReset: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <button
        type="button"
        onClick={() => {
          this.props.onReset();
          this.setState({ failed: false });
        }}
      >
        ลองใหม่
      </button>
    );
  }
}

function Harness({ loader }: { loader: () => Promise<{ default: () => JSX.Element }> }) {
  const useLazy = useMemo(() => retryableLazy(loader), [loader]);
  return <Inner useLazy={useLazy} />;
}

function Inner({ useLazy }: { useLazy: ReturnType<typeof retryableLazy> }) {
  const { Component: Lazy, retry, exhausted } = useLazy();
  return (
    <>
      {exhausted ? <p>รีโหลดหน้า</p> : null}
      <Catch onReset={retry}>
        <Suspense fallback={<p>กำลังโหลด</p>}>
          <Lazy />
        </Suspense>
      </Catch>
    </>
  );
}

describe("retryableLazy", () => {
  it("reject ครั้งแรกแล้ว resolve ครั้งที่สองหลังกดลองใหม่", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const loader = vi
      .fn()
      .mockRejectedValueOnce(new Error("chunk"))
      .mockResolvedValue({ default: () => <p>โหลดแล้ว</p> });
    render(<Harness loader={loader} />);
    const retry = await screen.findByRole("button", { name: "ลองใหม่" });
    await userEvent.click(retry);
    expect(await screen.findByText("โหลดแล้ว")).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("reject ทุกครั้งจนครบจำนวนที่ลองได้แล้วเข้าสถานะ exhausted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const loader = vi.fn().mockRejectedValue(new Error("chunk"));
    render(<Harness loader={loader} />);
    for (let i = 0; i < MAX_LAZY_RETRIES; i++) {
      const retry = await screen.findByRole("button", { name: "ลองใหม่" });
      await act(async () => {
        await userEvent.click(retry);
      });
    }
    expect(await screen.findByText("รีโหลดหน้า")).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(MAX_LAZY_RETRIES + 1);
  });
});
