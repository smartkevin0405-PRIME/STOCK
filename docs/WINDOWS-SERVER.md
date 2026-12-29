# 윈도우 노트북을 서버로 쓰기 (Tailscale https)

클라우드 가입이나 카드 인증 없이, 집에 있는 윈도우 노트북을 STOCK 서버로 써요.
포맷할 필요가 없고, 노트북은 평소처럼 써도 돼요. 비용은 전기 요금(월 1~2천 원 정도)뿐이에요.

```
 노트북 (STOCK 서버, 127.0.0.1:8787)
    └─ Tailscale Funnel ──https──▶ https://내노트북.xxxx.ts.net ◀── 내 폰 (STOCK 앱 / 크롬)
                                    인증서 자동, 공유기 설정 필요 없음
```

| 필요한 것 | |
|---|---|
| 64비트 윈도우 10(1803 이상) 또는 11 | 예: 삼성 노트북 9 (NT930X5J) ✅ |
| 계속 전원 연결 + 인터넷 | 꺼져 있는 동안은 예약주문·가격 알림이 멈춰요 |
| Tailscale 계정 | 무료. 구글·마이크로소프트·GitHub 계정으로 로그인 (카드 필요 없음) |

## 1. 설치 (명령어 한 줄)

1. 노트북을 충전기에 꽂고 인터넷 연결
2. **시작 버튼 우클릭 → `Windows PowerShell(관리자)`** (윈도우 11은 `터미널(관리자)`) → 예
3. 아래를 붙여넣기 → 엔터:

```powershell
irm https://raw.githubusercontent.com/smartkevin0405-PRIME/STOCK/main/scripts/windows/install.ps1 -OutFile $env:TEMP\stock-install.ps1; powershell -ExecutionPolicy Bypass -File $env:TEMP\stock-install.ps1
```

스크립트가 알아서 하는 일 (7단계):

| 단계 | 하는 일 |
|---|---|
| 1 | Node.js 설치 (없을 때만) |
| 2 | Tailscale 설치 (없을 때만) |
| 3 | 서버 받기 → `C:\StockServer` |
| 4 | **로그인 비밀번호** 정하기 (8자 이상, 인터넷에 열리니 길고 어렵게) |
| 5 | 전원 연결 시 절전 안 함, **덮개 닫아도 계속 켜짐**, 화면만 5분 뒤 꺼짐. 윈도우 업데이트 재부팅은 **새벽 2~8시에만** |
| 6 | 부팅하면 서버 자동 시작 (작업 스케줄러, **로그인 안 해도** 켜짐). 서버가 죽으면 5초 뒤 다시 켜짐 |
| 7 | https 주소 만들기 (Tailscale Funnel) — 아래 2장 |

중간에 할 일은 두 가지예요: 비밀번호 입력, 그리고 Tailscale 로그인·허용(2장).

## 2. Tailscale 로그인 + https 허용 (7단계에서)

1. 브라우저가 열리면(또는 화면에 나온 `https://login.tailscale.com/...` 주소를 열어서) 로그인 → 이 기기 연결 허용
2. 다음에 `Funnel is not enabled on your tailnet` 과 주소가 나오면 → 그 주소를 브라우저로 열어 **Enable** 누르기
   (HTTPS 인증서 허용을 물어보면 그것도 허용)
3. 끝나면 화면에 이렇게 나와요:

```
[완료] 폰에서 접속할 주소: https://내노트북이름.tail1234.ts.net
```

이 주소를 메모하세요. 처음 접속할 땐 인증서 발급 때문에 1분쯤 걸릴 수 있어요.

> 이 단계에서 막혔으면 설치는 그대로 두고, 나중에 관리자 터미널에서 `stock https` 만 다시 하면 돼요.

## 3. 배터리 보호 (권장)

계속 충전기에 꽂아두면 배터리가 빨리 상해요. 삼성 노트북은:
**Samsung Settings 앱 → 배터리 수명 연장(Battery Life Extender) 켜기** (85%까지만 충전)

덮개를 닫아둘 땐 통풍이 되게 두세요 (이불·소파 위 X).

## 4. 내 폰에서 접속

둘 중 편한 걸로 (둘 다 써도 돼요). **내 폰엔 Tailscale이 필요 없어요.**

**A. STOCK 앱 (APK)** — [APK.md](APK.md) 1~2장대로 설치 → 서버 주소에 `https://...ts.net` → 비밀번호

**B. 크롬 웹앱** — 크롬에서 `https://...ts.net` 열기 → 비밀번호 → 메뉴 ⋮ → **홈 화면에 추가**
https라서 웹앱도 폰 알림(웹 푸시)이 돼요: 더보기 → 가격 알림 · 폰 알림 → 알림 켜기

LTE로도 되는지 확인해보세요 (와이파이 끄고).

## 5. 폰 알림 설정 (선택)

- **크롬 웹앱(B):** 따로 할 것 없음. 원하면 `C:\StockServer\.env`의 `# 웹 푸시 연락처` 줄을 `VAPID_SUBJECT=mailto:내메일@example.com` 으로 바꾸고 `stock restart`
- **STOCK 앱(A):** [APK.md](APK.md) 4장대로 Firebase 설정. 서버 키 JSON 파일은:
  1. 관리자 터미널에서 `copy 다운로드한파일.json C:\StockServer\data\firebase.json`
  2. `notepad C:\StockServer\.env` → `# 앱 푸시` 줄에서 `# 앱 푸시(Firebase, 선택): ` 부분을 지워 `FIREBASE_SERVICE_ACCOUNT=C:/StockServer/data/firebase.json` 만 남기고 저장
  3. `stock restart`, 원본 JSON 파일은 지우기 (비밀 키예요)

## 6. 평소에 쓰는 명령어

**관리자 터미널**(시작 버튼 우클릭 → 관리자)에서. 설치 직후엔 터미널을 새로 열어야 `stock` 명령어가 보여요.

| 명령어 | 하는 일 |
|---|---|
| `stock status` | 켜져 있는지, 버전, 데이터 크기, 접속 주소 |
| `stock log` | 로그 보기 (Ctrl+C로 나오기, 서버는 계속 돌아요) |
| `stock restart` | 다시 켜기 |
| `stock update` | 새 버전 받기 (계좌 데이터는 그대로) |
| `stock backup` | 계좌 데이터를 **바탕화면**에 백업 |
| `stock passwd` | 로그인 비밀번호 바꾸기 (모든 기기 다시 로그인) |
| `stock https` | https 주소 다시 켜기 / 주소 확인 |
| `stock stop` / `stock start` | 끄기 / 켜기 |

- 새 버전은 저장소 main이 바뀌면 GitHub Actions가 자동으로 만들어 Releases(`server-latest`)에 올려요. 노트북에서는 `stock update`만
- 파일 위치: 프로그램 `C:\StockServer\app`, 계좌 데이터 `C:\StockServer\data`, 설정 `C:\StockServer\.env`, 로그 `C:\StockServer\server.log`
- `.env`와 `data` 폴더는 관리자만 열 수 있게 잠겨 있어요 (비밀번호·서명 키가 있어서)

**자동 백업:** 서버가 하루 한 번 계좌 DB를 `C:\StockServer\data\backups\stock-날짜.db`로 백업해요 (14일치 보관, 앱의 더보기 › 설정에서 마지막 백업 확인).
노트북 안에만 있으면 고장 났을 때 같이 사라지니, `.env`에 `BACKUP_DIR=C:/Users/내이름/OneDrive/stock-backup` 처럼 클라우드와 동기화되는 폴더를 넣고 `stock restart` 하는 걸 추천해요.
자동 백업에서 복원: `stock stop` → `C:\StockServer\data`의 `stock.db`, `stock.db-wal`, `stock.db-shm`을 다른 곳으로 옮기기 → 백업 파일을 `C:\StockServer\data\stock.db`로 복사 → `stock start`

**전체 백업(푸시 키·로그인 키 포함)도 가끔 해두세요.** 노트북이 고장 나면 계좌 데이터도 같이 사라져요. `stock backup` 후 바탕화면의 `stock-backup-날짜` 폴더를 구글 드라이브 등에 올려두면 안전해요.
복원: `stock stop` → 백업 폴더 안의 파일을 `C:\StockServer\data`에 덮어쓰기 → `stock start`

## 7. 재부팅되면?

- 윈도우 업데이트가 재부팅해도 **로그인 없이** 서버와 Tailscale이 다시 켜져요 (몇 분 걸림). 계좌 데이터는 안전해요
- 재부팅은 새벽 2~8시에만 하게 설정돼 있어요 (설정 → Windows 업데이트 → 고급 옵션 → 사용 시간 08:00~02:00)
- 직접 재부팅해도 마찬가지로 알아서 켜져요

## 8. 문제 해결

| 증상 | 확인할 것 |
|---|---|
| `관리자 권한이 필요해요` | 시작 버튼 우클릭 → **관리자**로 연 터미널인지 |
| `stock`을 못 찾음 | 터미널을 새로 열기. 그래도 안 되면 `C:\StockServer\stock status` |
| Node.js·Tailscale 자동 설치 실패 | <https://nodejs.org> (LTS), <https://tailscale.com/download> 에서 직접 설치 후 설치 명령어 다시 |
| `서버를 받지 못했어요` | GitHub 저장소 → Releases에 `server-latest`가 있는지 (main에 올라간 뒤 Actions의 **Server bundle**이 끝나야 생겨요) |
| 폰에서 접속 안 됨 | ① `stock status`가 [켜짐]인지 ② 주소가 `https://...ts.net`인지 ③ `stock https` 다시 (Funnel 허용 안 했을 수 있어요) |
| 재부팅 후 폰에서 접속 안 됨 | 작업 표시줄 Tailscale 아이콘 → 설정 → **Run unattended** 켜져 있는지 |
| "비밀번호를 너무 많이 틀렸어요" | 5분 기다리기 (또는 `stock restart`) |
| 덮개 닫으면 꺼짐 | 전원 연결돼 있는지 (배터리일 땐 평소처럼 절전해요) |
| 완전히 지우기 | `stock stop` → 작업 스케줄러에서 `STOCK Server` 삭제 → `C:\StockServer` 폴더 삭제 (계좌 데이터도 지워져요) |

## 참고: 어떻게 돌아가나

- 서버는 `127.0.0.1`(노트북 안)에서만 열려요. 밖에서는 Tailscale Funnel을 통한 https로만 들어와요. 그래서 공유기 포트를 열 필요가 없어요
- 단, Funnel 주소는 **인터넷 누구나 접속 화면까지는 볼 수 있어요.** 비밀번호를 길고 어렵게 하세요 (5번 틀리면 5분 막혀요)
- 서버 묶음은 [PHONE-SERVER.md](PHONE-SERVER.md)와 같아요: GitHub Actions가 `scripts/bundle-server.sh`로 만든 `stock-server.tar.gz` (Node.js만 있으면 실행, npm install 필요 없음)
- 스크립트: `scripts/windows/install.ps1`(설치), `stock.ps1`(관리 명령어), `run.ps1`(작업 스케줄러가 돌리는 반복 실행기)
