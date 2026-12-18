#!/data/data/com.termux/files/usr/bin/bash
# 안 쓰는 안드로이드 폰을 STOCK 서버로 만들기 (Termux). 설명: docs/PHONE-SERVER.md
# Termux에서:
#   curl -fsSLo install.sh https://raw.githubusercontent.com/smartkevin0405-PRIME/STOCK/main/scripts/termux/install.sh && bash install.sh
# 다시 실행해도 괜찮아요 (계좌 데이터·비밀번호는 그대로 두고 프로그램만 새로)
set -euo pipefail

REPO="${STOCK_REPO:-smartkevin0405-PRIME/STOCK}"
BRANCH="${STOCK_BRANCH:-main}"
RAW="https://raw.githubusercontent.com/$REPO/$BRANCH/scripts/termux"
HOME_DIR="$HOME/stock"
ENV_FILE="$HOME_DIR/.env"

say() { printf '\n\033[1;32m▶ %s\033[0m\n' "$*"; }
fail() { printf '\n\033[1;31m❌ %s\033[0m\n' "$*"; exit 1; }

[ -n "${PREFIX:-}" ] && [[ "$PREFIX" == *com.termux* ]] || fail "Termux 앱 안에서 실행해주세요"

say "1/6 Termux 패키지 업데이트 (몇 분 걸려요)"
export DEBIAN_FRONTEND=noninteractive
pkg update -y -o Dpkg::Options::=--force-confnew
pkg upgrade -y -o Dpkg::Options::=--force-confnew

say "2/6 Node.js 설치"
pkg install -y nodejs-lts curl tar
# node:sqlite가 플래그 없이 되는 버전: 22.13 이상
node_ok() {
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2> /dev/null
}
if ! node_ok; then
  echo "nodejs-lts가 오래돼서 최신 nodejs로 바꿀게요"
  pkg install -y nodejs
fi
node_ok || fail "Node.js 22.13 이상이 필요해요 (지금: $(node -v 2> /dev/null || echo 없음))"
echo "Node.js $(node -v), CPU $(uname -m)"

say "3/6 관리 명령어(stock) 설치"
mkdir -p "$HOME_DIR/data"
curl -fsSL "$RAW/stock" -o "$PREFIX/bin/stock"
chmod +x "$PREFIX/bin/stock"

say "4/6 서버 받기"
stock update

say "5/6 설정"
if [ -f "$ENV_FILE" ] && grep -q '^APP_PASSWORD=.' "$ENV_FILE"; then
  echo "기존 설정을 그대로 써요 ($ENV_FILE). 비밀번호 바꾸기: stock passwd"
else
  echo "앱에 들어갈 때 쓸 로그인 비밀번호를 정해주세요 (8자 이상, 화면에 안 보여요)"
  while true; do
    read -rsp "비밀번호: " p1 < /dev/tty; echo
    read -rsp "한 번 더: " p2 < /dev/tty; echo
    if [ "${#p1}" -lt 8 ]; then echo "8자 이상으로 해주세요"; continue; fi
    if [[ "$p1" == *"'"* ]]; then echo "작은따옴표(')는 빼주세요"; continue; fi
    if [ "$p1" != "$p2" ]; then echo "두 번 입력이 달라요"; continue; fi
    break
  done
  cat > "$ENV_FILE" <<EOF
# STOCK 폰 서버 설정 (바꾼 뒤 stock restart)
APP_PASSWORD='$p1'
HOST=0.0.0.0
PORT=8787
MARKET_DATA=live
DATA_DIR=$HOME_DIR/data
WEB_DIR=$HOME_DIR/app/web
NODE_ENV=production
# 요청마다 남는 로그 줄이기 (저장공간 아끼기)
LOG_LEVEL=warn
# 웹 푸시 연락처 (선택): VAPID_SUBJECT=mailto:내메일@example.com
# 앱 푸시(Firebase, 선택): FIREBASE_SERVICE_ACCOUNT=$HOME_DIR/data/firebase.json
EOF
  chmod 600 "$ENV_FILE"
  unset p1 p2
fi

say "6/6 폰을 켜면 자동으로 서버 켜기 (Termux:Boot)"
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/start-stock" <<'EOF'
#!/data/data/com.termux/files/usr/bin/sh
# 폰 부팅 → Termux:Boot가 실행 → STOCK 서버 켜기
termux-wake-lock
sleep 20
stock start
EOF
chmod +x "$HOME/.termux/boot/start-stock"
echo "Termux:Boot 앱을 깔고 한 번 열어둬야 자동으로 켜져요 (안 깔면 재부팅 후 직접 stock start)"

stock start || true

cat <<EOF

────────────────────────────────────────
🎉 설치 끝!

남은 일 (docs/PHONE-SERVER.md 4~6단계):
 1. 이 폰과 내 폰에 Tailscale 앱 설치 → 같은 구글 계정으로 로그인
 2. Tailscale 앱에서 이 폰의 IP(100.으로 시작) 확인
 3. 내 폰 STOCK 앱 → 서버 주소: http://100.x.x.x:8787 → 비밀번호 입력
 4. 이 폰 설정 → 배터리: Termux·Termux:Boot·Tailscale을 "절전 예외"로

자주 쓰는 명령어: stock status / stock log / stock update / stock backup
────────────────────────────────────────
EOF
