FROM python:3.12-slim

# ffmpeg: ใช้นับรถจากกล้อง (BE7)
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

# โครงเดียวกับ repo: /app/backend (โค้ด) และ /app/data (mount จาก compose)
WORKDIR /app/backend

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PYTHONUNBUFFERED=1 \
    PATH="/app/backend/.venv/bin:$PATH" \
    TN_HOST=0.0.0.0 \
    TN_PORT=8765

# ติดตั้ง dependency ก่อน เพื่อใช้ cache ของ layer (ต้องมี pyproject.toml จาก BE1)
COPY pyproject.toml uv.lock* ./
RUN uv sync --no-dev --no-install-project

COPY . .

EXPOSE 8765

# default_app เป็น factory ของ HD2 (tn/api.py) ที่โหลดกราฟถนนและโมเดลจาก env
CMD ["sh", "-c", "exec uvicorn --factory tn.api:default_app --host \"$TN_HOST\" --port \"$TN_PORT\" --no-access-log"]
