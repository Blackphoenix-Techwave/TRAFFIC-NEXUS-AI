import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Camera } from "@/api/types";
import { seriousViolations } from "@/test/helpers";
import {
  EventTimeline,
  ListRow,
  NearbyCameraRow,
  NotificationItem,
  SavedPlaceChips,
  SavedPlaceRow,
  SavedPlaceTile,
  SavedRouteRow,
  SearchResultRow,
  SourceList,
} from "../lists";
import { StatusBadge } from "../status-badge";

const AS_OF = "2026-01-01T03:42:00Z";
const camera: Camera = {
  camera_id: "cam-1",
  name: "ถ.สายกลาง",
  district: "วัฒนา",
  freshness: "live",
  location: { lat: 13.7, lng: 100.5 },
  source: null,
  status_label: "LIVE",
  stream_url: "https://example.test/live.m3u8",
  as_of: AS_OF,
};

describe("SourceList / EventTimeline", () => {
  it("SourceList: ทุกรายการมีป้ายขอบเขต item และไม่มีป้าย owner", () => {
    const { container } = render(
      <SourceList
        title="ที่มาของข้อมูล"
        items={[
          { id: "1", text: "ผู้ใช้ตอบ ยังอยู่ 8 คน", statusLabel: "VERIFIED", asOf: AS_OF },
          { id: "2", text: "กล้อง CCTV เห็นตรงกัน", statusLabel: "LIVE", asOf: AS_OF, source: "cctv" },
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "ที่มาของข้อมูล" })).toBeInTheDocument();
    expect(container.querySelectorAll("ul > li")).toHaveLength(2);
    expect(container.querySelectorAll("[data-badge-scope='item']")).toHaveLength(2);
    expect(container.querySelector("[data-badge-scope='owner']")).toBeNull();
  });

  it("EventTimeline ใช้ <ol> เรียงตามลำดับ และแต่ละรายการมีป้ายของแหล่ง", () => {
    const { container } = render(
      <EventTimeline
        title="ลำดับเหตุการณ์"
        items={[
          { id: "a", time: "14:12", text: "ผู้ใช้แจ้งพร้อมรูป", statusLabel: "DEMO_DATA", asOf: AS_OF },
          {
            id: "b",
            time: "14:15",
            text: "กล้องเห็นตรงกัน",
            statusLabel: "SIMULATED",
            asOf: "not-a-date",
          },
        ]}
      />,
    );
    const items = container.querySelectorAll("ol > li");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("14:12");
    expect(screen.getAllByTestId("status-badge")[1]).toHaveTextContent("เวลาข้อมูลไม่ทราบ");
  });
});

describe("SourceList: ลิงก์ภายนอก", () => {
  const one = (href: string) => [
    { id: "1", text: "แหล่งข่าว", statusLabel: "LIVE" as const, asOf: AS_OF, href },
  ];

  it("https ที่ปลอดภัยเป็นลิงก์แท็บใหม่", () => {
    render(<SourceList title="ที่มา" items={one("https://example.test/s")} />);
    const a = screen.getByRole("link", { name: "แหล่งข่าว" });
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
  });

  it.each(["javascript:alert(1)", "//evil.test/x", "https://user:pass@evil.test/"])(
    "ไม่เป็นลิงก์เมื่อ href เป็น %s",
    (bad) => {
      render(<SourceList title="ที่มา" items={one(bad)} />);
      expect(screen.queryByRole("link")).toBeNull();
      expect(screen.getByText("แหล่งข่าว")).toBeInTheDocument();
    },
  );
});

describe("ListRow และแถวชนิดต่าง ๆ", () => {
  it("ListRow: เป็นลิงก์เมื่อมี href ชื่อขึ้นต้น เปิดรายละเอียด", () => {
    render(
      <ListRow
        title="อุบัติเหตุ รถชน 2 คัน"
        meta="450 ม."
        status={<StatusBadge status="verified">ยืนยันแล้ว</StatusBadge>}
        href="/incident/inc-1"
      />,
    );
    const link = screen.getByRole("link", { name: "เปิดรายละเอียด อุบัติเหตุ รถชน 2 คัน" });
    expect(link).toHaveAttribute("href", "/incident/inc-1");
    expect(link.className).toContain("min-h-15");
  });

  it("ListRow: เป็นปุ่มเมื่อไม่มี href และเรียก onClick", () => {
    const onClick = vi.fn();
    render(<ListRow title="ก่อสร้าง" onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "เปิดรายละเอียด ก่อสร้าง" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("NotificationItem: ยังไม่อ่านมีกรอบเน้นและป้ายใหม่", () => {
    render(<NotificationItem title="เส้นทางช้าลง" time="5 นาทีที่แล้ว" unread onClick={() => {}} />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("border-primary");
    expect(btn).toHaveTextContent("ใหม่");
  });

  it("NotificationItem: ลิงก์ภายนอกต้องเป็น https ที่ปลอดภัย", () => {
    const { rerender } = render(
      <NotificationItem title="ข่าว" time="1 น." href="https://example.test/a" />,
    );
    const a = screen.getByRole("link");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
    for (const bad of ["javascript:alert(1)", "//evil.test/x", "https://user:pass@evil.test/"]) {
      rerender(<NotificationItem title="ข่าว" time="1 น." href={bad} />);
      expect(screen.queryByRole("link")).toBeNull();
      expect(screen.getByText("ข่าว")).toBeInTheDocument();
    }
  });

  it("SearchResultRow เรียก onSelect", () => {
    const onSelect = vi.fn();
    render(<SearchResultRow name="ตลาดสด" address="ถ.สายกลาง" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: /ตลาดสด/ }));
    expect(onSelect).toHaveBeenCalled();
  });

  it("NearbyCameraRow: แสดงอายุภาพและป้ายสถานะข้อมูลของกล้อง (owner หนึ่งป้าย)", () => {
    const { container } = render(
      <NearbyCameraRow camera={camera} distance="300 ม." href="/camera/cam-1" />,
    );
    expect(screen.getByRole("link", { name: "กล้อง ถ.สายกลาง" })).toHaveAttribute(
      "href",
      "/camera/cam-1",
    );
    expect(container).toHaveTextContent("วัฒนา · 300 ม. · สด");
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
    expect(screen.getByTestId("status-badge")).toHaveAttribute("data-status", "LIVE");
  });

  it("NearbyCameraRow: ป้ายไม่ถูกต้องแสดงสถานะไม่ทราบ ไม่ซ่อน", () => {
    render(
      <NearbyCameraRow camera={{ ...camera, status_label: "BOGUS" as never }} onClick={() => {}} />,
    );
    expect(screen.getByTestId("status-badge")).toHaveTextContent("ไม่ทราบสถานะข้อมูล");
  });
});

describe("ที่ประจำและเส้นทางประจำ", () => {
  it("SavedPlaceChips: กลุ่มมีชื่อ ลิงก์มีเวลา และปุ่มเพิ่ม", () => {
    render(
      <SavedPlaceChips
        places={[
          { id: "h", label: "บ้าน", etaMin: 24, href: "/route" },
          { id: "g", label: "ยิม", etaMin: 15, href: "/route" },
        ]}
        addHref="/search"
      />,
    );
    const group = screen.getByRole("group", { name: "ปลายทางที่บันทึกไว้" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "บ้าน · 24 นาที" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "+ เพิ่มที่ประจำ" })).toHaveAttribute("href", "/search");
  });

  it("SavedPlaceRow และ SavedPlaceTile", () => {
    const onSelect = vi.fn();
    render(
      <>
        <SavedPlaceRow name="บ้าน" hint="แก้ไข" href="/search" />
        <SavedPlaceTile name="ที่ทำงาน" onSelect={onSelect} />
      </>,
    );
    expect(screen.getByRole("link", { name: /บ้าน/ })).toHaveAttribute("href", "/search");
    fireEvent.click(screen.getByRole("button", { name: "ที่ทำงาน" }));
    expect(onSelect).toHaveBeenCalled();
  });

  it("SavedRouteRow: สวิตช์มีชื่อเส้นทางและเรียก onAlertChange พร้อมป้ายข้อมูลหนึ่งป้าย", () => {
    const onAlertChange = vi.fn();
    const { container } = render(
      <SavedRouteRow
        title="บ้าน → ที่ทำงาน"
        schedule="จ–ศ · ออก 07:30"
        statusText="▲ ตอนนี้ช้ากว่าปกติ ~12 นาที"
        alertOn={false}
        onAlertChange={onAlertChange}
        statusLabel="SIMULATED"
        asOf={AS_OF}
      />,
    );
    fireEvent.click(screen.getByRole("switch", { name: "แจ้งเตือนเส้นทาง บ้าน → ที่ทำงาน" }));
    expect(onAlertChange).toHaveBeenCalledWith(true);
    expect(container.querySelectorAll("[data-badge-scope='owner']")).toHaveLength(1);
  });

  it("ผ่าน axe", async () => {
    const { container } = render(
      <main>
        <ul>
          <li>
            <ListRow title="แถว" onClick={() => {}} />
          </li>
          <li>
            <NearbyCameraRow camera={camera} onClick={() => {}} />
          </li>
        </ul>
        <SavedPlaceChips places={[{ id: "h", label: "บ้าน", href: "/route" }]} />
      </main>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});
