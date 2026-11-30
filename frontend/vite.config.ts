/// <reference types="vitest/config" />
import path from "node:path";

import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// ผู้ให้ไทล์แผนที่ได้ Referer เฉพาะต้นทางเมื่อข้ามโดเมน
const headers = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
};
// เลือก API ปลายทางด้วย TN_API_TARGET ตอนรันคำสั่ง (ค่าเริ่มต้น http://127.0.0.1:8765 = backend ในเครื่อง)
//   TN_API_TARGET=https://api-traffic-nexus.flsrw.dev npm run dev
// ไม่ต้องสร้างไฟล์ .env: ไฟล์นี้อ่าน process.env ตรง ๆ และ Vite ไม่โหลด frontend/.env เข้า process.env ตอนอ่าน config
// ใน container ตั้ง TN_DEV_HOST=0.0.0.0 และ TN_API_TARGET=http://backend:8765 (ดู docker-compose.yml)
const devHost = process.env.TN_DEV_HOST ?? "127.0.0.1";
const apiTarget = process.env.TN_API_TARGET ?? "http://127.0.0.1:8765";
// ปลายทาง https หลัง Cloudflare ต้องส่ง host ของปลายทาง ไม่เช่นนั้น TLS handshake ล้ม
const proxy = { "/api": { target: apiTarget, changeOrigin: true } };
// โดเมนที่เปิดผ่าน reverse proxy / tunnel (Vite บล็อก Host อื่นที่ไม่ใช่ localhost) เพิ่มได้ด้วย TN_ALLOWED_HOSTS=a.com,b.com
const allowedHosts = (process.env.TN_ALLOWED_HOSTS ?? "traffic-nexus.flsrw.dev")
  .split(",")
  .map((h) => h.trim())
  .filter(Boolean);

export default defineConfig(({ mode }) => {
  // mode "phone": HTTPS ใบรับรองเอง และเปิดในวง LAN เพื่อให้มือถือขอตำแหน่งได้
  const phone = mode === "phone";
  if (phone) {
    console.warn(
      "\n[dev:phone] คำเตือน: ทุกคนในวง WiFi เดียวกันเข้าแอปและเรียก /api ผ่านเครื่องนี้ได้ ปิดเมื่อใช้เสร็จ\n",
    );
  }
  return {
    plugins: [react(), tailwindcss(), ...(phone ? [basicSsl()] : [])],
    resolve: { alias: { "@": path.resolve(__dirname, "src") } },
    publicDir: false,
    server: {
      host: phone ? "0.0.0.0" : devHost,
      port: 5199,
      strictPort: true,
      allowedHosts,
      headers,
      proxy,
    },
    preview: { host: devHost, port: 4199, strictPort: true, allowedHosts, headers, proxy },
    build: {
      // Tailwind v4 ต้องการ @property, color-mix() และ cascade layers
      target: ["chrome111", "edge111", "safari16.4", "firefox128"],
    },
    test: {
      environment: "jsdom",
      globals: true,
      include: ["src/**/*.test.{ts,tsx}"],
      // เทสต์ในคลัง ui ยังขาด test helper
      exclude: ["**/node_modules/**", "src/ui/**"],
      setupFiles: ["src/map/__tests__/setup.ts"],
      passWithNoTests: true,
      css: false,
    },
  };
});
