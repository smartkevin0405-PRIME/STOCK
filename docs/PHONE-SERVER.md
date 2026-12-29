# 안 쓰는 폰을 서버로 쓰기 (Termux + Tailscale)

클라우드 가입이나 카드 인증 없이, 서랍 속 안드로이드 폰을 STOCK 서버로 써요.
도메인, 공유기 포트 열기도 필요 없어요. 비용 0원.

```
 서버 폰 (Termux에서 STOCK 서버)  ◀── Tailscale (무료 VPN, 암호화) ──▶  내 폰 (STOCK 앱)
   충전기 꽂아두고 와이파이에 연결                                         LTE·밖에서도 접속
```

| 서버 폰 조건 | |
|---|---|
| 안드로이드 7 이상 | Termux가 안드로이드 7부터 돼요 (갤럭시 A10e ✅, S4 ❌) |
| 메모리 2GB 이상 | 서버가 쓰는 메모리는 100MB 안팎 |
| 계속 충전기 + 와이파이 | 꺼져 있는 동안은 예약주문·가격 알림이 멈춰요 |

아이폰은 서버로 못 써요 (배경에서 계속 실행이 안 돼요).
윈도우 노트북이 있으면 그쪽이 더 안정적이고 https도 돼요 → [WINDOWS-SERVER.md](WINDOWS-SERVER.md)

> Family Link(자녀 보호)가 걸린 폰은 앱 설치·VPN·사용 시간 제한 때문에 막힐 수 있어요. 보호자가 감독을 해제한 뒤 쓰세요.

## 1. 서버 폰 준비

1. (권장) 설정 → 소프트웨어 업데이트 → 최신으로
2. 와이파이 연결, 구글 계정 로그인 (Tailscale 로그인에 써요)
3. 크롬에서 **F-Droid** 받기: <https://f-droid.org> → Download F-Droid → 설치 (출처를 알 수 없는 앱 허용)
4. F-Droid에서 두 개 설치:
   - **Termux**
   - **Termux:Boot** (폰을 켜면 서버 자동 시작)
5. **Termux:Boot을 한 번 열었다 닫기** (한 번 열어야 부팅 때 동작해요)

> Termux와 Termux:Boot은 **둘 다 F-Droid에서** 받아야 해요. 플레이스토어 버전과 섞으면 서로 연결이 안 돼요.

## 2. 서버 설치 (명령어 한 줄)

Termux를 열고 아래를 붙여넣기 → 엔터:

```bash
curl -fsSLo install.sh https://raw.githubusercontent.com/smartkevin0405-PRIME/STOCK/main/scripts/termux/install.sh && bash install.sh
```

- 중간에 `[Y/n]` 같은 걸 물으면 엔터
- **로그인 비밀번호**를 물어보면 8자 이상으로 정하기 (앱에 들어갈 때 써요)
- 10~20분쯤 걸려요. 마지막에 `🎉 설치 끝!`이 나오면 성공
- 처음 켤 때 전체 종목 목록(약 11,000개)을 받느라 1분쯤 더 걸려요

설치되는 것: Node.js, `stock` 명령어, 서버(`~/stock/app`), 설정(`~/stock/.env`), 부팅 자동 시작(`~/.termux/boot/start-stock`)
계좌 데이터는 `~/stock/data`에 저장돼요.

## 3. 꺼지지 않게 설정 (중요)

삼성 폰은 배경에 있는 앱을 잘 죽여요. 메뉴 이름은 버전마다 조금 달라요.

1. 설정 → **배터리 및 디바이스 케어** → 배터리 → **백그라운드 사용 제한**
   - "사용하지 않는 앱을 절전 상태로 전환" **끄기**
   - **절전 예외 앱**에 Termux, Termux:Boot, Tailscale 추가
2. 설정 → 애플리케이션 → **Termux** → 배터리 → **제한 없음** (또는 "최적화 안 함")
3. 알림창의 Termux 알림에 "wake lock held"가 보이면 OK (`stock start`가 자동으로 켜요)
4. (권장) 배터리 보호 기능이 있으면 켜기 (85%까지만 충전). 배터리가 부풀면 바로 쓰지 마세요

## 4. Tailscale로 두 폰 연결

1. **두 폰 모두** 플레이스토어에서 **Tailscale** 설치
2. 두 폰 모두 **같은 구글 계정**으로 로그인 → 연결(Connect) → VPN 허용
3. 서버 폰 Tailscale 앱에서 **이 폰의 IP** 확인 (`100.`으로 시작, 예: `100.101.102.103`)
4. 서버 폰: 설정 → 연결 → 기타 연결 설정 → VPN → Tailscale ⚙️ → **상시 VPN** 켜기 (재부팅해도 자동 연결)

Tailscale은 개인용 무료 요금제로 충분하고 카드가 필요 없어요. 주소가 `http://`여도 Tailscale이 두 폰 사이를 암호화해요.

## 5. 내 폰에서 접속

1. STOCK 앱(APK) 설치 — [APK.md](APK.md) 1~2장
2. 앱 첫 화면 → 서버 주소: `http://100.x.x.x:8787` (4장 3번에서 본 IP) → **연결하기**
3. 비밀번호 입력 → 끝!

와이파이를 끄고 LTE로도 되는지 확인해보세요. 안 되면 내 폰의 Tailscale이 켜져 있는지 보세요.
(내 폰도 상시 VPN으로 해두면 편해요. 다른 VPN 앱과는 같이 못 써요)

## 6. 폰 알림 (선택, Firebase)

가격 알림·체결 알림을 앱이 꺼져 있을 때도 받으려면 [APK.md](APK.md) 4장대로 Firebase를 설정해요 (무료, 카드 필요 없음).
서버 키 파일(APK.md 4-3)은 서버 폰에 이렇게 넣어요:

1. 서버 키 JSON 파일을 서버 폰의 **다운로드** 폴더로 옮기기 (카톡 나에게 보내기, 구글 드라이브 등)
2. Termux에서:

```bash
termux-setup-storage
```

(저장공간 허용 누르기) 그다음:

```bash
cp ~/storage/downloads/파일이름.json ~/stock/data/firebase.json && chmod 600 ~/stock/data/firebase.json
```

3. `nano ~/stock/.env` → `# 앱 푸시` 줄 맨 앞의 `# `를 지워서 `FIREBASE_SERVICE_ACCOUNT=...` 로 만들고 저장 (Ctrl+O, 엔터, Ctrl+X)
4. `stock restart`
5. 다운로드 폴더의 원본 JSON 파일은 지우기 (비밀 키예요)

## 7. 평소에 쓰는 명령어 (Termux에서)

| 명령어 | 하는 일 |
|---|---|
| `stock status` | 켜져 있는지, 버전, 데이터 크기 |
| `stock log` | 로그 보기 (Ctrl+C로 나오기, 서버는 계속 돌아요) |
| `stock restart` | 다시 켜기 |
| `stock update` | 새 버전 받기 (계좌 데이터는 그대로) |
| `stock backup` | 계좌 데이터를 **다운로드** 폴더로 백업 (먼저 `termux-setup-storage` 한 번) |
| `stock passwd` | 로그인 비밀번호 바꾸기 (모든 기기 다시 로그인) |
| `stock stop` / `stock start` | 끄기 / 켜기 |

- 서버가 갑자기 죽으면 5초 뒤 알아서 다시 켜져요
- 폰을 재부팅하면 Termux:Boot이 20초쯤 뒤 서버를 켜요
- 새 버전은 저장소 main이 바뀌면 GitHub Actions가 자동으로 만들어 Releases(`server-latest`)에 올려요. 폰에서는 `stock update`만 하면 돼요

**자동 백업:** 서버가 하루 한 번 계좌 DB를 `~/stock/data/backups/stock-날짜.db`로 백업해요 (14일치 보관, 앱의 더보기 › 설정에서 마지막 백업 확인). 다운로드 폴더에 두려면 `termux-setup-storage`를 한 번 한 뒤 `~/stock/.env`에 `BACKUP_DIR=/data/data/com.termux/files/home/storage/downloads/stock-backup`을 넣고 `stock restart`.
자동 백업에서 복원: `stock stop` → `mkdir -p ~/stock/old && mv ~/stock/data/stock.db* ~/stock/old/` → `cp ~/stock/data/backups/stock-날짜.db ~/stock/data/stock.db` → `stock start`

**전체 백업(푸시 키·로그인 키 포함)도 가끔 해두세요.** 폰이 고장 나면 계좌 데이터도 같이 사라져요. `stock backup` 후 다운로드 폴더의 `stock-backup-날짜` 폴더를 구글 드라이브 등에 올려두면 안전해요.
복원: `stock stop` → `cp -r ~/storage/downloads/stock-backup-날짜/. ~/stock/data/` → `stock start`

## 8. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| 설치 중 `pkg` 오류 / 다운로드 실패 | 와이파이 확인 후 `bash install.sh` 다시 (처음부터 다시 해도 괜찮아요) |
| `Node.js 22.13 이상이 필요해요` | `pkg upgrade` 후 다시. 그래도 안 되면 폰 안드로이드 버전이 너무 오래된 것 |
| `stock update`에서 "받지 못했어요" | GitHub 저장소 → Releases에 `server-latest`가 있는지 (main에 올라간 뒤 Actions의 **Server bundle**이 끝나야 생겨요) |
| 앱에서 "연결하지 못했어요" | ① 서버 폰 `stock status`가 🟢인지 ② 두 폰 Tailscale이 켜져 있는지 ③ 주소가 `http://100...:8787`인지 (`https` 아님) |
| 몇 시간 뒤에 꺼져 있음 | 3장 배터리 설정 다시. `stock log`에서 마지막 줄 확인 |
| 재부팅 후 안 켜짐 | Termux:Boot을 F-Droid에서 받았는지, 한 번 열었는지. 급하면 Termux 열고 `stock start` |
| "비밀번호를 너무 많이 틀렸어요" | 5분 기다리기 (또는 `stock restart`) |
| 저장공간 부족 | `stock status`로 데이터 크기 확인. 로그는 5MB 넘으면 알아서 정리돼요 |

## 참고: 어떻게 돌아가나

- GitHub Actions(`.github/workflows/server-bundle.yml`)가 `scripts/bundle-server.sh`로 서버와 웹앱을 **파일 하나 + 웹 폴더**로 묶어요 (`stock-server.tar.gz`, 1MB 안팎).
  폰에서는 `npm install`이나 빌드 없이 Node.js만으로 실행돼서, 메모리가 작은 폰에서도 가벼워요
- 폰 서버는 Caddy(https) 없이 `http://`로 열려요. 집 와이파이 안의 다른 기기도 `http://폰IP:8787`로 접속할 수 있으니 비밀번호는 꼭 어렵게
- 웹 브라우저 푸시(웹 푸시)는 https가 필요해서 이 방식에선 안 돼요. 안드로이드 앱 푸시(Firebase)는 돼요
