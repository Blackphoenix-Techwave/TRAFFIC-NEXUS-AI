// แผงล่าง (ui/components/map-bottom-sheet) ต้องไม่ซ่อนส่วนอื่นจาก screen reader และไม่กักโฟกัส
// พึ่ง patches/vaul+1.1.2.patch (vaul ส่ง modal ต่อให้ Radix) ถ้า patch ไม่ถูก apply เทสต์นี้จะล้ม
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MapBottomSheet } from "@/ui/components/map-bottom-sheet";
if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
describe("MapBottomSheet: การเข้าถึง", () => {
  it("ไม่ตั้ง aria-hidden ให้ส่วนอื่นของหน้า", async () => {
    render(
      <>
        <nav aria-label="เมนูหลัก">
          <a href="/">แผนที่</a>
        </nav>
        <MapBottomSheet title="แผง">
          <button type="button">ในแผง</button>
        </MapBottomSheet>
      </>,
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelectorAll("[data-aria-hidden], [aria-hidden=true] nav")).toHaveLength(0);
    expect(screen.getByRole("navigation", { name: "เมนูหลัก" })).toBeInTheDocument();
  });
  it("Tab ในแผงไม่ถูกส่งต่อให้ตัววนโฟกัส (เบราว์เซอร์เลื่อนโฟกัสออกจากแผงได้)", () => {
    const outer = vi.fn();
    render(
      <div onKeyDown={(e) => outer(e.key)}>
        <MapBottomSheet title="แผง">
          <button type="button">ในแผง</button>
        </MapBottomSheet>
      </div>,
    );
    const btn = screen.getByRole("button", { name: "ในแผง" });
    const ev = fireEvent.keyDown(btn, { key: "Tab" });
    expect(ev).toBe(true); // ไม่ preventDefault: เบราว์เซอร์ยังเลื่อนโฟกัสเอง
    expect(outer).not.toHaveBeenCalledWith("Tab");
    // ปุ่มอื่นยังส่งต่อตามปกติ
    fireEvent.keyDown(btn, { key: "Enter" });
    expect(outer).toHaveBeenCalledWith("Enter");
  });
});
