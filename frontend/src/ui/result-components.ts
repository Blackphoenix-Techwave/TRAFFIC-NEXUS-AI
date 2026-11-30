import type { ComponentType } from "react";
import type { components } from "@/api/generated/schema";
import { AICard } from "@/ui/components/ai/ai-card";
import { AIDetections } from "@/ui/components/camera/ai-detections";
import { CameraTile } from "@/ui/components/camera/camera-tile";
import { VideoPlayer } from "@/ui/components/camera/video-player";
import { LiveBadge } from "@/ui/components/display-parts";
import { EtaRange } from "@/ui/components/eta-range";
import { ExplainPanel } from "@/ui/components/explain-panel";
import { DepartureChart, ForecastSteps, SpreadForecast } from "@/ui/components/forecast";
import {
  EventTimeline,
  NearbyCameraRow,
  SavedPlaceChips,
  SavedRouteRow,
  SourceList,
} from "@/ui/components/lists";
import { NavHud } from "@/ui/components/nav-hud";
import { CameraCard } from "@/ui/components/photo-camera";
import { ImpactCard, StatTiles } from "@/ui/components/profile";
import {
  CommuteCard,
  DepartureBars,
  DepartureOptions,
  RouteImpactCard,
  RouteOptionCard,
} from "@/ui/components/route";
import { TrafficStrip } from "@/ui/components/traffic-strip";
import { IncidentCard, QuickVerify, Summary } from "@/ui/components/voting";
import { DataTableLazy } from "@/ui/data/DataTableLazy";
import { Map } from "@/ui/map/map";
import { CameraPin, IncidentPin } from "@/ui/map/map-pins";
import { RoadLayer } from "@/ui/map/road-layer";

// NFR6.5: ทะเบียนคอมโพเนนต์ที่แสดงผลลัพธ์ ชนิดบังคับให้เจ้าของป้ายมี statusLabel+asOf หรือฟิลด์สัญญา status_label+as_of
type StatusLabelValue = components["schemas"]["StatusLabel"];

export type Labelled = { status_label: StatusLabelValue; as_of: string };
export type LabelProps = { statusLabel: StatusLabelValue; asOf: string };
export type LabelledKeys<P> = {
  [K in keyof P]-?: NonNullable<P[K]> extends Labelled ? K : never;
}[keyof P];
// ห่อด้วย [...] เพื่อไม่ให้ distribute บน union และให้ never ได้ false (R-10)
export type HasLabel<P> = [P] extends [LabelProps]
  ? true
  : [LabelledKeys<P>] extends [never]
    ? false
    : true;

export type OwnerCheck<P> = HasLabel<P> extends true ? unknown : { __missingStatusLabel: never };

export function defineOwner<P>(component: ComponentType<P> & OwnerCheck<P>) {
  return { role: "owner", component } as const;
}

/** ส่วนประกอบ: ไม่มีป้ายของตัวเอง ใช้ภายในเจ้าของป้ายที่ระบุเท่านั้น */
export function definePart<P>(component: ComponentType<P>, parents: readonly string[]) {
  return { role: "part", component, parents } as const;
}

/** รายละเอียดหลายแหล่ง: แต่ละรายการมีป้าย "item" ของแหล่งนั้น ไม่มีป้าย owner */
export function defineMultiSource<P>(component: ComponentType<P>) {
  return { role: "multi-source", component } as const;
}

export type ResultRole = "owner" | "part" | "multi-source";

export interface ResultEntry {
  role: ResultRole;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: ComponentType<any>;
  parents?: readonly string[];
}

export const RESULT_COMPONENTS = {
  // เจ้าของป้าย (security-requirements: ทะเบียนคอมโพเนนต์ที่แสดงผลลัพธ์)
  RouteOptionCard: defineOwner(RouteOptionCard),
  AICard: defineOwner(AICard),
  CameraTile: defineOwner(CameraTile),
  CameraCard: defineOwner(CameraCard),
  NavHud: defineOwner(NavHud),
  IncidentCard: defineOwner(IncidentCard),
  Summary: defineOwner(Summary),
  ForecastSteps: defineOwner(ForecastSteps),
  SpreadForecast: defineOwner(SpreadForecast),
  RouteImpactCard: defineOwner(RouteImpactCard),
  DepartureChart: defineOwner(DepartureChart),
  DepartureOptions: defineOwner(DepartureOptions),
  CommuteCard: defineOwner(CommuteCard),
  ImpactCard: defineOwner(ImpactCard),
  StatTiles: defineOwner(StatTiles),
  NearbyCameraRow: defineOwner(NearbyCameraRow),
  DataTable: defineOwner(DataTableLazy),
  Map: defineOwner(Map),
  SavedRouteRow: defineOwner(SavedRouteRow),
  QuickVerify: defineOwner(QuickVerify),
  // รายละเอียดหลายแหล่ง (NFRD3-Q1)
  ExplainPanel: defineMultiSource(ExplainPanel),
  SourceList: defineMultiSource(SourceList),
  EventTimeline: defineMultiSource(EventTimeline),
  // ส่วนประกอบ
  EtaRange: definePart(EtaRange, ["RouteOptionCard", "CommuteCard"]),
  TrafficStrip: definePart(TrafficStrip, ["RouteOptionCard"]),
  DepartureBars: definePart(DepartureBars, ["DepartureOptions"]),
  SavedPlaceChips: definePart(SavedPlaceChips, ["CommuteCard"]),
  RoadLayer: definePart(RoadLayer, ["Map"]),
  IncidentPin: definePart(IncidentPin, ["Map"]),
  CameraPin: definePart(CameraPin, ["Map"]),
  VideoPlayer: definePart(VideoPlayer, ["CameraTile"]),
  LiveBadge: definePart(LiveBadge, ["CameraTile", "CameraCard"]),
  AIDetections: definePart(AIDetections, ["CameraTile"]),
} as const satisfies Record<string, ResultEntry>;

/** คอมโพเนนต์ที่ไม่แสดงผลลัพธ์ พร้อมเหตุผลต่อชื่อ (เทสต์ coverage ตรวจว่าทุก export อยู่ในทะเบียนหรือรายการนี้) */
export const NON_RESULT_COMPONENTS: Record<string, string> = {
  AiAnswerLog: "ตัวห่อ role=log สำหรับคำตอบ AICard ไม่มีเนื้อหาของตัวเอง",
  AttributionBar: "แถบอ้างอิงแหล่งที่มา (attribution) ไม่ใช่ผลคำนวณ และซ่อนไม่ได้",
  BackLink: "ลิงก์นำทาง ไม่แสดงข้อมูล",
  DataStatusBadge: "เป็นตัวป้ายเอง ไม่ใช่คอมโพเนนต์ที่ต้องมีป้าย",
  DayChips: "ตัวเลือกวัน ค่าที่ผู้ใช้เลือกเอง",
  DayPicker: "ตัวเลือกวัน ค่าที่ผู้ใช้เลือกเอง",
  ErrorText: "ข้อความผิดพลาดของฟิลด์ ไม่ใช่ผลคำนวณ",
  FontSizeControl: "ตัวควบคุมขนาดตัวอักษร ค่าที่ผู้ใช้เลือกเอง",
  FooterCTA: "ปุ่มดำเนินการท้ายหน้า ไม่แสดงข้อมูล",
  IncidentPicker: "ตัวเลือกประเภทเหตุที่ผู้ใช้เลือกเอง",
  InfoList: "รายการหัวข้อ-ค่าแบบทั่วไป ค่ามาจากเจ้าของป้ายที่ใช้ห่อ",
  LaneCheckboxGrid: "ช่องเลือกเลนที่ผู้ใช้เลือกเอง",
  ListRow: "แถวนำทางทั่วไป ข้อความและสถานะมาจากผู้เรียก ไม่ใช่ผลคำนวณของ U3",
  LocationRow: "ชื่อสถานที่ที่จะแจ้ง (ไม่รับพิกัด) ไม่ใช่ผลคำนวณ",
  MapBottomSheet: "แผงล่างของแผนที่ เป็นตัวห่อ เนื้อหามีเจ้าของป้ายของตัวเอง",
  MapControls: "ปุ่มซูมและเลื่อนแผนที่ ไม่แสดงข้อมูล",
  ModeSegment: "ตัวเลือกโหมดที่ผู้ใช้เลือกเอง",
  NotificationItem:
    "ข้อความแจ้งเตือนที่ U13 ประกอบมา พร้อมเวลาที่ส่ง ถ้า U13 ใส่ตัวเลขที่คำนวณต้องเพิ่มเข้าทะเบียนก่อน",
  OnboardingSlide: "สไลด์แนะนำการใช้งาน เนื้อหาคงที่",
  PageDots: "จุดบอกขั้นของสไลด์ ไม่แสดงข้อมูล",
  PhotoPreview: "ตัวอย่างรูปที่ผู้ใช้เลือกเอง ไม่ใช่ผลคำนวณ",
  PlayButton: "ปุ่มเล่นและหยุด ไม่แสดงข้อมูล",
  ProfileCard: "บัตรผู้ใช้ไม่ระบุตัวตน แสดงผลอย่างเดียว",
  QueueLegend: "คำอธิบายสัญลักษณ์ระดับคิว ข้อความคงที่",
  ReportTypeTile: "ไทล์เลือกประเภทเหตุที่ผู้ใช้จะแจ้ง",
  RouteEndpoints: "จุดเริ่มต้นและปลายทางที่ผู้ใช้กรอก ไม่ใช่ผลคำนวณ",
  RouteOptionList: "กลุ่ม radio ที่ห่อ RouteOptionCard ซึ่งเป็นเจ้าของป้ายอยู่แล้ว",
  SafetyStatus: "สถานะความปลอดภัยที่ผู้ใช้เลือกเอง ไม่ใช่ผลคำนวณ (ถ้า U13 ใช้แสดงข้อมูลจราจรต้องเพิ่มเข้าทะเบียน)",
  SavedPlaceRow: "ชื่อที่ประจำที่ผู้ใช้บันทึกเอง ไม่ใช่ผลคำนวณ",
  SavedPlaceTile: "ชื่อที่ประจำที่ผู้ใช้บันทึกเอง ไม่ใช่ผลคำนวณ",
  SearchField: "ช่องค้นหา ไม่แสดงข้อมูล",
  SearchResultRow: "ชื่อสถานที่จากการค้นหา ไม่ใช่ผลคำนวณ (ถ้า U13 ใส่ระยะที่คำนวณต้องเพิ่มเข้าทะเบียน)",
  SettingsGroup: "กลุ่มการตั้งค่า แสดงผลอย่างเดียว",
  SettingsRow: "แถวการตั้งค่า ค่าที่ผู้ใช้เลือกเอง",
  StatusBadge:
    "สถานะการยืนยันของเหตุ (DS) ไม่ใช่ป้ายสถานะข้อมูล ใช้ภายใน IncidentCard, Summary, QuickVerify",
  Stepper: "ตัวบอกขั้นของฟอร์ม ไม่แสดงข้อมูล",
  SuccessPanel: "ข้อความยืนยันว่าส่งรายงานแล้ว ไม่ใช่ผลคำนวณ",
  TextButton: "ปุ่มข้อความ ไม่แสดงข้อมูล",
  TimeBadge: "ป้ายขั้นเวลาของแผนที่คาดการณ์ ค่ามาจาก ForecastSteps ที่เป็นเจ้าของป้าย",
  TimeSlider: "ตัวเลื่อนเวลาของแผนที่ ค่าที่ผู้ใช้เลือกเอง",
  TrafficLegend: "คำอธิบายสัญลักษณ์ระดับจราจร ข้อความคงที่",
  UiErrorBoundary: "ขอบเขตข้อผิดพลาด แสดงเฉพาะรหัสข้อผิดพลาด",
  VideoControls: "ปุ่มควบคุมวิดีโอ ไม่แสดงข้อมูล",
  VideoSeek: "ตัวเลือกย้อนดู ค่าที่ผู้ใช้เลือกเอง",
  VoteBar: "จำนวนโหวตของผู้ใช้ ป้ายสถานะข้อมูลอยู่ที่ IncidentCard ซึ่งเป็นเจ้าของ",
};
