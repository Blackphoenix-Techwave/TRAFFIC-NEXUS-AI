// การคำนวณกล้องนำทางแบบ pure (FE5) ผลใช้กับ map.easeTo ได้ตรง
import type { LonLat } from "../routes/types";
export type NavMode = "2d" | "3d";
export const MIN_ZOOM_2D = 16;
export const ZOOM_3D = 17;
export const PITCH_3D = 62;
/** ตำแหน่งผู้ใช้ในโหมด 3D: สัดส่วนความสูงจากขอบบนของพื้นที่ที่มองเห็น (ไม่รวมส่วนที่แผงบัง) */
export const USER_Y_3D = 0.72;
export interface Padding {
  top: number;
  bottom: number;
  left: number;
  right: number;
}
export interface Camera {
  center: LonLat;
  zoom: number;
  bearing: number;
  pitch: number;
  padding: Padding;
}
export interface Viewport {
  /** ความสูงของแผนที่ (px) */
  heightPx: number;
  /** ความสูงที่ถูกแผงล่างบังจากขอบล่างของแผนที่ (px) */
  obscuredBottomPx: number;
  /** ความสูงที่ถูก HUD บังจากขอบบนของแผนที่ (px) ไม่ส่ง = 0 */
  obscuredTopPx?: number;
}
/** 2D: มองตรง ทิศเหนือขึ้น ซูมอย่างน้อย 16 (ผู้ใช้ซูมเข้าเองไว้ก็คงไว้) จุดอยู่กลางพื้นที่ที่มองเห็น */
export function camera2D(pos: LonLat, currentZoom: number, view: Viewport): Camera {
  const { top, bottom } = clampObscured(view);
  return {
    center: pos,
    zoom: Math.max(MIN_ZOOM_2D, Number.isFinite(currentZoom) ? currentZoom : MIN_ZOOM_2D),
    bearing: 0,
    pitch: 0,
    padding: { top, bottom, left: 0, right: 0 },
  };
}
/**
 * 3D: กล้องตามหลัง เอียง 62 องศา ซูม 17 หันตามทิศ ไม่ทราบทิศใช้ 0
 * padding บนดันจุดของผู้ใช้ลงไปที่ 72% ของพื้นที่ที่มองเห็น ให้เห็นถนนข้างหน้ามากขึ้น
 */
export function camera3D(pos: LonLat, heading: number | null, view: Viewport): Camera {
  const { top: hud, bottom } = clampObscured(view);
  const visible = Math.max(0, view.heightPx - hud - bottom);
  // จุดกลางของ padding = top + (H - top - bottom) / 2 ต้องเท่ากับ hud + USER_Y_3D * visible
  const top = Math.max(0, Math.round(hud + (2 * USER_Y_3D - 1) * visible));
  return {
    center: pos,
    zoom: ZOOM_3D,
    bearing: heading ?? 0,
    pitch: PITCH_3D,
    padding: { top, bottom, left: 0, right: 0 },
  };
}
export function cameraFor(
  mode: NavMode,
  pos: LonLat,
  heading: number | null,
  currentZoom: number,
  view: Viewport,
): Camera {
  return mode === "3d" ? camera3D(pos, heading, view) : camera2D(pos, currentZoom, view);
}
/** ส่วนที่บังได้รวมกันไม่เกิน 80% ของแผนที่ (แผงล่างไม่เกินครึ่ง) ที่เหลือยังต้องเห็นผู้ใช้ */
function clampObscured({ heightPx, obscuredBottomPx, obscuredTopPx = 0 }: Viewport): { top: number; bottom: number } {
  const h = Math.max(0, heightPx);
  const ok = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  const bottom = Math.min(ok(obscuredBottomPx), h * 0.5);
  const top = Math.min(ok(obscuredTopPx), Math.max(0, h * 0.8 - bottom));
  return { top: Math.round(top), bottom: Math.round(bottom) };
}
