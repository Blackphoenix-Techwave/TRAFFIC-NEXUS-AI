// NFR12.1: รหัสข้อผิดพลาดของ UI ที่ log ได้ (ไม่มีข้อความ ไม่มี stack ไม่มีพิกัด)
export const UI_ERROR_CODES = {
  camera: "E-UI-CAMERA-01",
  table: "E-UI-TABLE-01",
  map: "E-UI-MAP-01",
  ai: "E-UI-AI-01",
  unknown: "E-UI-UNKNOWN",
} as const;

export type UiErrorCode = (typeof UI_ERROR_CODES)[keyof typeof UI_ERROR_CODES];
