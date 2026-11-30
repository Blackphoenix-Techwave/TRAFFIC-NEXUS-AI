// ESLint 8 ไม่มีชนิดในตัวและแผนไม่เพิ่ม @types/eslint: ประกาศเฉพาะส่วนที่ eslint-config.test.ts ใช้
declare module "eslint" {
  export class ESLint {
    constructor(options?: { cwd?: string });
    calculateConfigForFile(filePath: string): Promise<unknown>;
  }
}
