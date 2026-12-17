#!/usr/bin/env bash
# 서버 + 웹앱을 Node.js만 있으면 바로 실행되는 묶음으로 만들기 (폰 서버용, docs/PHONE-SERVER.md)
# 결과: dist-bundle/stock-server.tar.gz
#   stock-server/server.mjs  서버 (패키지까지 한 파일로 합침, npm install 필요 없음)
#   stock-server/web/        빌드된 웹앱
#   stock-server/VERSION     만든 날짜와 커밋
# 사용: npm ci 후 bash scripts/bundle-server.sh
set -euo pipefail
cd "$(dirname "$0")/.."

out=dist-bundle
rm -rf "$out"
mkdir -p "$out/stock-server"

npm run build
cp -r apps/web/dist "$out/stock-server/web"

# fastify 같은 CommonJS 패키지가 ESM 묶음 안에서 require를 쓸 수 있게 banner 추가
npx esbuild apps/server/src/index.ts \
  --bundle --platform=node --format=esm --target=node22 \
  --external:bufferutil --external:utf-8-validate \
  --banner:js="import { createRequire as __stockRequire } from 'node:module'; const require = __stockRequire(import.meta.url);" \
  --outfile="$out/stock-server/server.mjs" \
  --log-level=warning

echo "$(date -u +%Y-%m-%dT%H:%MZ) $(git rev-parse --short HEAD 2>/dev/null || echo unknown)" > "$out/stock-server/VERSION"

tar -czf "$out/stock-server.tar.gz" -C "$out" stock-server
echo "만듦: $out/stock-server.tar.gz ($(du -h "$out/stock-server.tar.gz" | cut -f1))"
