FROM node:20-slim

WORKDIR /app

# ติดตั้ง dependency ก่อน เพื่อให้ cache layer ใช้ซ้ำได้
COPY package.json package-lock.json ./
# patches/ ต้องมาก่อน npm ci: postinstall (patch-package) แก้ vaul ให้แผงล่างไม่ซ่อนส่วนอื่นจาก screen reader
COPY patches ./patches
RUN npm ci

COPY . ./

# ผูกทุก interface ใน container (อ่านใน vite.config.ts)
ENV TN_DEV_HOST=0.0.0.0

EXPOSE 5199

CMD ["npm", "run", "dev"]
