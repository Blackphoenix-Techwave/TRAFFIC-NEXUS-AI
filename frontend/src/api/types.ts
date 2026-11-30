// ชนิดข้อมูลของสัญญา API: สร้างจาก contracts/openapi.json ผ่าน `make contracts` (BR2.20)
// ไฟล์นี้ re-export จาก generated/schema.ts โดยคงชื่อเดิมของ U1 ห้ามเขียนชนิดของสัญญาเองนอก generated/
import type { components } from "./generated/schema";

type Schemas = components["schemas"];

export type StatusLabel = Schemas["StatusLabel"];
export type SourceId = Schemas["SourceId"];
export type PlanKind = Schemas["PlanKind"];
export type GeoPoint = Schemas["GeoPoint"];
export type UserLocation = Schemas["UserLocation"];
export type BBox = Schemas["BBox"];
export type ErrorBody = Schemas["ErrorBody"];
export type SourceStatus = Schemas["SourceStatus"];
export type ComponentInfo = Schemas["ComponentInfo"];
export type HealthResponse = Schemas["HealthResponse"];
export type RouteFactor = Schemas["RouteFactor"];
export type RouteOption = Schemas["RouteOption"];
export type Camera = Schemas["Camera"];
export type RouteCompareResponse = Schemas["RouteCompareResponse"];
export type Severity = Schemas["Severity"];
export type IncidentKind = Schemas["IncidentKind"];
export type Incident = Schemas["Incident"];
export type IncidentListResponse = Schemas["IncidentListResponse"];
export type JobState = Schemas["JobState"];
export type Job = Schemas["Job"];
export type SegmentGeometry = Schemas["SegmentGeometry"];
export type SimulationRun = Schemas["SimulationRunResponse"];
export type QueueSnapshot = Schemas["Snapshot"];
export type Scenario = Schemas["Scenario"];
export type Attribution = Schemas["Attribution"];

export const TERMINAL_STATES: JobState[] = ["succeeded", "failed", "cancelled", "timed_out"];
