import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Camera } from "@/api/types";
import { seriousViolations } from "@/test/helpers";
import { CameraCard, PhotoPreview } from "../photo-camera";
import {
  ImpactCard,
  OnboardingSlide,
  ProfileCard,
  SettingsGroup,
  SettingsRow,
  StatTiles,
} from "../profile";

const AS_OF = "2026-01-01T03:42:00Z";
const camera: Camera = {
  camera_id: "cam-1",
  name: "ถ.สายกลาง",
  district: "วัฒนา",
  freshness: "delayed",
  location: { lat: 13.7, lng: 100.5 },
  source: null,
  status_label: "DEMO_DATA",
  stream_url: "https://example.test/live.m3u8",
  as_of: AS_OF,
};

describe("PhotoPreview", () => {
  let create: ReturnType<typeof vi.fn>;
  let revoke: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    create = vi.fn(() => "blob:mock-1");
    revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
  });
  afterEach(() => vi.restoreAllMocks());
  const file = () => new File(["x"], "a.jpg", { type: "image/jpeg" });

  it("สร้าง object URL แสดงรูป และ revoke เมื่อ unmount", () => {
    const { unmount } = render(<PhotoPreview file={file()} alt="พรีวิวรูป" onConfirm={() => {}} />);
    expect(screen.getByRole("img", { name: "พรีวิวรูป" })).toHaveAttribute("src", "blob:mock-1");
    unmount();
    expect(revoke).toHaveBeenCalledWith("blob:mock-1");
  });

  it("เปลี่ยนไฟล์แล้ว revoke URL เดิมและสร้างใหม่", () => {
    create.mockReturnValueOnce("blob:a").mockReturnValueOnce("blob:b");
    const { rerender } = render(<PhotoPreview file={file()} alt="x" onConfirm={() => {}} />);
    rerender(<PhotoPreview file={file()} alt="x" onConfirm={() => {}} />);
    expect(revoke).toHaveBeenCalledWith("blob:a");
    expect(screen.getByRole("img")).toHaveAttribute("src", "blob:b");
  });

  it("ใช้รูปนี้ส่ง file เดิมกลับ ไม่เรียก fetch", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const f = file();
    const onConfirm = vi.fn();
    render(<PhotoPreview file={f} alt="x" onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "ใช้รูปนี้" }));
    expect(onConfirm).toHaveBeenCalledWith(f);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("สวิตช์แสดงจุดเบลอมีชื่อ ปุ่มถ่ายใหม่และเลือกจากคลังเรียก callback", () => {
    const onRetake = vi.fn();
    const onPick = vi.fn();
    render(
      <PhotoPreview
        file={file()}
        alt="x"
        onConfirm={() => {}}
        onRetake={onRetake}
        onPick={onPick}
      />,
    );
    const sw = screen.getByRole("switch", { name: "แสดงจุดที่ระบบเบลอให้อัตโนมัติ" });
    expect(sw).toBeChecked();
    fireEvent.click(sw);
    expect(sw).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "ถ่ายใหม่" }));
    fireEvent.click(screen.getByRole("button", { name: "เลือกจากคลังรูป" }));
    expect(onRetake).toHaveBeenCalled();
    expect(onPick).toHaveBeenCalled();
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <PhotoPreview file={file()} alt="พรีวิว" onConfirm={() => {}} />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("CameraCard", () => {
  it("แสดงอายุภาพ ชื่อ และป้ายข้อมูล owner หนึ่งป้าย", () => {
    const { container } = render(
      <CameraCard camera={camera} note="AI พบเหตุ" href="/camera/cam-1" />,
    );
    expect(screen.getByRole("article", { name: "กล้อง ถ.สายกลาง" })).toBeInTheDocument();
    expect(container).toHaveTextContent("วัฒนา · ล่าช้า · AI พบเหตุ");
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    expect(container.querySelector("[data-testid='live-badge']")).toBeNull();
  });

  it("กล้องสดมีป้าย LIVE และภาพนิ่งที่ไม่ผ่าน safeUrl ไม่ถูกแสดง", () => {
    const { container, rerender } = render(
      <CameraCard camera={{ ...camera, freshness: "live" }} snapshotSrc="javascript:alert(1)" />,
    );
    expect(screen.getByTestId("live-badge")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    rerender(
      <CameraCard
        camera={{ ...camera, freshness: "live" }}
        snapshotSrc="https://example.test/a.jpg"
      />,
    );
    expect(container.querySelector("img")).toHaveAttribute("src", "https://example.test/a.jpg");
  });
});

describe("โปรไฟล์และการตั้งค่า", () => {
  it("ImpactCard และ StatTiles มีป้าย owner หนึ่งป้ายต่อชุด", () => {
    const { container } = render(
      <>
        <ImpactCard
          title="ผลจากที่คุณช่วยสัปดาห์นี้"
          helped={420}
          hoursSaved={31}
          streakDays={5}
          statusLabel="DEMO_DATA"
          asOf={AS_OF}
        />
        <StatTiles
          stats={[
            { value: "3", label: "รายงาน" },
            { value: "12", label: "ช่วยยืนยัน" },
            { value: "92%", label: "ความแม่นยำ" },
          ]}
          statusLabel="DEMO_DATA"
          asOf={AS_OF}
        />
      </>,
    );
    expect(container).toHaveTextContent("ช่วยคนราว 420 คนเลี่ยงรถติด · ประหยัดเวลารวม ~31 ชม.");
    expect(container).toHaveTextContent("ช่วยต่อเนื่อง 5 วัน");
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(2);
    expect(container.querySelectorAll("dl dt")).toHaveLength(3);
  });

  it("SettingsRow ผูกสวิตช์กับ label ด้วย aria-labelledby และสลับค่าได้", () => {
    function Harness() {
      const [on, setOn] = useState(true);
      return (
        <SettingsGroup title="การแจ้งเตือน">
          <SettingsRow
            label="เส้นทางประจำ"
            description="เมื่อช้าลง ≥ 10 นาที"
            checked={on}
            onCheckedChange={setOn}
          />
        </SettingsGroup>
      );
    }
    render(<Harness />);
    expect(screen.getByRole("region", { name: "การแจ้งเตือน" })).toBeInTheDocument();
    const sw = screen.getByRole("switch", { name: "เส้นทางประจำ" });
    expect(sw).toBeChecked();
    fireEvent.click(sw);
    expect(sw).not.toBeChecked();
  });

  it("ProfileCard และ OnboardingSlide แสดงผลอย่างเดียวและผ่าน axe", async () => {
    const { container } = render(
      <main>
        <ProfileCard name="ผู้ใช้ไม่ระบุตัวตน" note="ข้อมูลเก็บในเครื่องนี้" />
        <OnboardingSlide title="รู้ว่ารถติดตรงไหน" body="ดูสภาพจราจรพร้อมสาเหตุ" />
      </main>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "รู้ว่ารถติดตรงไหน" })).toBeInTheDocument();
    expect(await seriousViolations(container)).toEqual([]);
  });
});
