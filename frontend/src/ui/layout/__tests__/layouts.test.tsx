import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { seriousViolations } from "@/test/helpers";
import { Header } from "../header";
import { DesktopLayout, MapLayout, PageLayout } from "../layouts";
import { SidePanel } from "../side-panel";
import { TabBar } from "../tab-bar";
import { TopBar } from "../top-bar";

function mobile(pathname = "/") {
  return {
    header: <Header pathname={pathname} unreadCount={2} />,
    tabBar: <TabBar pathname={pathname} />,
  };
}

describe("MapLayout", () => {
  it("เรียง banner → ช่องค้นหา → main → nav ตาม A1 และมี main เดียว", () => {
    const { header, tabBar } = mobile();
    render(
      <MapLayout
        header={header}
        tabBar={tabBar}
        search={<a href="/route">จะไปไหน? ดูเวลาและเส้นทาง</a>}
      >
        <section aria-label="แผนที่สภาพจราจรรอบตัวคุณ">แผนที่</section>
      </MapLayout>,
    );
    const landmarks = ["banner", "link", "main", "navigation"].map((r) =>
      r === "link"
        ? screen.getByRole("link", { name: "จะไปไหน? ดูเวลาและเส้นทาง" })
        : screen.getByRole(r),
    );
    for (let i = 0; i < landmarks.length - 1; i++) {
      expect(
        landmarks[i].compareDocumentPosition(landmarks[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("ราก w-full h-dvh; main เป็นตัวเลื่อน/ตัดเนื้อหา ส่วน header กับ tab bar ไม่อยู่ใน main", () => {
    const { header, tabBar } = mobile();
    const { container } = render(
      <MapLayout header={header} tabBar={tabBar}>
        x
      </MapLayout>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("h-dvh");
    expect(root.className).toContain("w-full");
    const main = screen.getByRole("main");
    expect(main.className).toContain("flex-1");
    expect(main).not.toContainElement(screen.getByRole("banner"));
    expect(main).not.toContainElement(screen.getByRole("navigation"));
  });

  it("ไม่ส่ง search ไม่มีกล่องค้นหา", () => {
    const { header, tabBar } = mobile();
    const { container } = render(
      <MapLayout header={header} tabBar={tabBar}>
        x
      </MapLayout>,
    );
    expect(container.querySelectorAll("a[href='/route']").length).toBe(1); // เฉพาะแท็บเส้นทาง
  });

  it("main รับโฟกัสด้วยโปรแกรมได้ (tabindex=-1) สำหรับเป้าหมายของลิงก์ข้าม", () => {
    const { header, tabBar } = mobile();
    render(
      <MapLayout header={header} tabBar={tabBar}>
        x
      </MapLayout>,
    );
    expect(screen.getByRole("main")).toHaveAttribute("id", "main");
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
  });

  it("aria-current ของ TabBar ใน layout ตาม pathname และ Tab ผ่าน header ก่อน", async () => {
    const { header, tabBar } = mobile("/");
    render(
      <MapLayout header={header} tabBar={tabBar}>
        <button type="button">ซูมเข้า</button>
      </MapLayout>,
    );
    expect(
      within(screen.getByRole("navigation")).getByRole("link", { name: "แผนที่" }),
    ).toHaveAttribute("aria-current", "page");
    await userEvent.tab();
    expect(screen.getByRole("link", { name: /การแจ้งเตือน/ })).toHaveFocus();
  });

  it("ผ่าน axe", async () => {
    const { header, tabBar } = mobile();
    const { container } = render(
      <MapLayout header={header} tabBar={tabBar}>
        <section aria-label="แผนที่สภาพจราจรรอบตัวคุณ">แผนที่</section>
      </MapLayout>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("PageLayout", () => {
  it("แสดง header, main, footer, tab bar ตามลำดับ", () => {
    const { header, tabBar } = mobile("/route");
    render(
      <PageLayout
        header={header}
        tabBar={tabBar}
        footer={<footer aria-label="แหล่งที่มาของข้อมูล">แหล่ง</footer>}
      >
        <p>เนื้อหา</p>
      </PageLayout>,
    );
    const seq = [
      screen.getByRole("banner"),
      screen.getByRole("main"),
      screen.getByRole("contentinfo", { name: "แหล่งที่มาของข้อมูล" }),
      screen.getByRole("navigation"),
    ];
    for (let i = 0; i < seq.length - 1; i++) {
      expect(
        seq[i].compareDocumentPosition(seq[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("main เลื่อนในตัว (overflow-y-auto) และรากสูง h-dvh", () => {
    const { header } = mobile();
    const { container } = render(
      <PageLayout header={header}>
        <p>x</p>
      </PageLayout>,
    );
    expect(screen.getByRole("main").className).toContain("overflow-y-auto");
    expect((container.firstElementChild as HTMLElement).className).toContain("h-dvh");
  });

  it("ไม่ส่ง tabBar ไม่มี navigation", () => {
    const { header } = mobile();
    render(
      <PageLayout header={header}>
        <p>x</p>
      </PageLayout>,
    );
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("className ที่ส่งมาต่อท้ายคลาสของราก (tailwind-merge ให้ค่าที่ส่งมาชนะ)", () => {
    const { header } = mobile();
    const { container } = render(
      <PageLayout header={header} className="bg-card">
        <p>x</p>
      </PageLayout>,
    );
    const cls = (container.firstElementChild as HTMLElement).className;
    expect(cls).toContain("bg-card");
    expect(cls).not.toContain("bg-background");
  });

  it("เนื้อหายาวอยู่ใน main ทั้งหมด", () => {
    const { header, tabBar } = mobile();
    render(
      <PageLayout header={header} tabBar={tabBar}>
        {Array.from({ length: 30 }, (_, i) => (
          <p key={i}>แถว {i}</p>
        ))}
      </PageLayout>,
    );
    expect(within(screen.getByRole("main")).getAllByText(/^แถว /)).toHaveLength(30);
  });

  it("ผ่าน axe", async () => {
    const { header, tabBar } = mobile("/route");
    const { container } = render(
      <PageLayout header={header} tabBar={tabBar}>
        <h2>เส้นทาง</h2>
      </PageLayout>,
    );
    expect(await seriousViolations(container)).toEqual([]);
  });
});

describe("DesktopLayout", () => {
  function desktop(pathname = "/") {
    return render(
      <DesktopLayout
        topBar={<TopBar pathname={pathname} />}
        sidePanel={<SidePanel>รายการ</SidePanel>}
      >
        <section aria-label="แผนที่สภาพจราจร">แผนที่</section>
      </DesktopLayout>,
    );
  }

  it("ลิงก์ข้ามเป็นองค์ประกอบแรกของหน้า ก่อน banner (P1)", () => {
    desktop();
    const skip = screen.getByRole("link", { name: "ข้ามไปเนื้อหาหลัก" });
    expect(skip).toHaveAttribute("href", "#main");
    expect(
      skip.compareDocumentPosition(screen.getByRole("banner")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("กด Tab ครั้งแรกโฟกัสลิงก์ข้าม และกด Enter แล้ว #main เป็นเป้าหมาย", async () => {
    desktop();
    await userEvent.tab();
    expect(screen.getByRole("link", { name: "ข้ามไปเนื้อหาหลัก" })).toHaveFocus();
    expect(document.getElementById("main")).toBe(screen.getByRole("main"));
  });

  it("main มี complementary (SidePanel 400px) และ region แผนที่อยู่ข้างใน", () => {
    desktop();
    const main = screen.getByRole("main");
    const panel = within(main).getByRole("complementary", { name: "รายละเอียดสภาพจราจร" });
    expect(panel.className).toContain("w-[400px]");
    expect(within(main).getByRole("region", { name: "แผนที่สภาพจราจร" })).toBeInTheDocument();
  });

  it("banner (TopBar) อยู่นอก main และมี nav 'เมนูหลัก' เดียว", () => {
    desktop();
    expect(screen.getByRole("main")).not.toContainElement(screen.getByRole("banner"));
    expect(screen.getAllByRole("navigation", { name: "เมนูหลัก" })).toHaveLength(1);
  });

  it("aria-current ของ TopBar ตาม pathname ที่ส่งเข้า layout", () => {
    desktop("/nearby");
    expect(screen.getByRole("link", { name: "ใกล้ฉัน" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "แผนที่" })).not.toHaveAttribute("aria-current");
  });

  it("รากสูง h-dvh และ main ไม่ล้นแนวตั้ง (min-h-0 flex-1)", () => {
    const { container } = desktop();
    expect((container.firstElementChild as HTMLElement).className).toContain("h-dvh");
    expect(screen.getByRole("main").className).toContain("min-h-0");
  });

  it("ผ่าน axe", async () => {
    const { container } = desktop("/route");
    expect(await seriousViolations(container)).toEqual([]);
  });
});
