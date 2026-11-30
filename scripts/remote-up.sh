#!/usr/bin/env bash
# รัน stack บน Docker remote (default: context kiri)
# 1) copy ./data ขึ้น named volume tn-data บนเครื่อง remote
# 2) build + up ด้วย docker-compose.yml + docker-compose.remote.yml
# ข้ามขั้น seed ได้ด้วย TN_SKIP_SEED=1 (เช่นเมื่อแก้แค่โค้ด)
set -euo pipefail
cd "$(dirname "$0")/.."

ctx="${TN_DOCKER_CONTEXT:-kiri}"
dk=(docker --context "$ctx")
compose=("${dk[@]}" compose -f docker-compose.yml -f docker-compose.remote.yml)

echo "context: $ctx"
"${dk[@]}" info --format 'remote: {{.Name}} ({{.OperatingSystem}})'

if [ "${TN_SKIP_SEED:-0}" != "1" ]; then
  echo "seed ./data -> volume tn-data"
  "${dk[@]}" volume create tn-data >/dev/null
  # COPYFILE_DISABLE กันไฟล์ ._* ของ macOS ติดไปด้วย
  COPYFILE_DISABLE=1 tar -C data -cf - . \
    | "${dk[@]}" run --rm -i -v tn-data:/d alpine tar -C /d -xf -
fi

# daemon kiri ไม่มี BuildKit (Builder-Version: 1) ถ้าใช้ buildx จะ fallback เป็น
# docker-container builder แล้วส่ง image เป็น tarball วนผ่าน Mac (~10 นาที/image)
# legacy builder build บน daemon โดยตรง เหลือแค่ upload build context
for svc in backend frontend; do
  echo "build $svc (legacy builder)"
  DOCKER_BUILDKIT=0 "${dk[@]}" build -t "traffic-nexus-$svc" "$svc"
done

"${compose[@]}" up -d --no-build "$@"
"${compose[@]}" ps
