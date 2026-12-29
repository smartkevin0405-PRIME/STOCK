import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { AuthService } from './auth';
import { BackupService, backupFromEnv } from './backup';
import { StockDirectory } from './market/directory';
import { DirectoryStore } from './market/directoryStore';
import { LiveExtras } from './market/extras';
import { LiveProvider } from './market/live';
import { MockProvider } from './market/mock';
import { SEED_STOCKS } from './market/mockStocks';
import { NaverSource, fetchNaverDirectory, fetchNaverRankings, fetchNaverUsEtfs } from './market/naver';
import type { MarketDataProvider } from './market/provider';
import { AchievementService } from './trading/achievements';
import { ReplayStore } from './replay/store';
import { openDb } from './trading/db';
import { AlertService } from './trading/alerts';
import { CorporateActions, fetchYahooEvents } from './trading/corporate';
import { fcmFromEnv } from './trading/fcm';
import { PushService, loadVapidKeys } from './trading/push';
import { TradingService } from './trading/service';
import { WatchlistService } from './trading/watchlist';
import { FallbackSource } from './market/sources';
import { YahooSource, fetchYahooDaily } from './market/yahoo';
import { kisFromEnv } from './market/kis';
import type { OrderBookFetcher } from './market/orderbookRoutes';
import { aiFromEnv } from './ai/provider';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
/** live(기본): 네이버·야후 실제 시세 / mock: 가짜 시세 */
const mode = process.env.MARKET_DATA ?? 'live';
const dataDir = process.env.DATA_DIR ?? join(process.cwd(), 'data');

let store: DirectoryStore | undefined;
let provider: MarketDataProvider;
let orderBook: OrderBookFetcher | undefined;

if (mode === 'mock') {
  provider = new MockProvider();
} else {
  const directory = new StockDirectory(SEED_STOCKS);
  store = new DirectoryStore({
    directory,
    file: join(dataDir, 'stocks.json'),
    fetchAll: async () => {
      const stocks = await fetchNaverDirectory();
      // ETF 목록만 막혀도 주식 목록은 갱신되게, 그땐 가지고 있던 ETF를 그대로 씀
      const etfs = await fetchNaverUsEtfs().catch((e: Error) => {
        console.log(`[stocks] 미국 ETF 목록 실패: ${e.message}`);
        return directory.list().filter((s) => s.market === 'US' && s.kind === 'etf');
      });
      return [...stocks, ...etfs];
    },
    minCount: 1_000,
    log: (m) => console.log(`[stocks] ${m}`),
  });
  await store.start();
  // 한투 키(KIS_APP_KEY·KIS_APP_SECRET)가 있으면 맨 앞에 (시세 조회만, 주문 불가)
  const kis = kisFromEnv(process.env, dataDir);
  if (kis) {
    console.log(`[kis] 한국투자증권 시세 사용 (${kis.env})`);
    orderBook = (stock) => kis.KR.fetchOrderBook(stock);
  }
  provider = new LiveProvider({
    directory,
    // 순서대로 시도: 앞 소스가 막히거나 못 주는 종목은 다음 소스로
    sources: {
      KR: new FallbackSource([...(kis ? [kis.KR] : []), new NaverSource('KR'), new YahooSource('KR')]),
      US: new FallbackSource([...(kis ? [kis.US] : []), new NaverSource('US'), new YahooSource('US')]),
    },
    extras: new LiveExtras(),
    rankings: (type, market) => fetchNaverRankings(type, market),
    indexHistory: fetchYahooDaily,
  });
}

await provider.start();
const db = openDb(join(dataDir, mode === 'mock' ? 'mock.db' : 'stock.db'));
const trading = new TradingService({ db, provider });
trading.start();
// 배당·액면분할: 실제 시세일 때만, 시작할 때 + 6시간마다 확인
const corporate = mode === 'mock' ? undefined : new CorporateActions(trading, provider, fetchYahooEvents);
const runCorporate = () => void corporate?.run().catch((e: Error) => console.log(`[corporate] ${e.message}`));
runCorporate();
const corporateTimer = setInterval(runCorporate, 6 * 3_600_000);
// 자동 백업: 하루 한 번 DATA_DIR/backups (BACKUP_DIR로 변경, BACKUP=off로 끔). 가짜 시세 계좌는 백업 안 함
const backup: BackupService | undefined = mode === 'mock' ? undefined : backupFromEnv(db, dataDir);
backup?.start();
// 폰 푸시 키: 처음 실행 때 만들어 DATA_DIR/vapid.json에 저장 (환경변수 VAPID_PUBLIC_KEY/PRIVATE_KEY로 지정 가능)
const vapid = loadVapidKeys(join(dataDir, 'vapid.json'));
// 푸시 서비스가 문제 있을 때 연락할 주소 (배포할 때 본인 주소로 바꾸기)
const push = new PushService(db, vapid.publicKey, PushService.webPushSender(vapid, process.env.VAPID_SUBJECT ?? 'mailto:admin@example.com'));
// 안드로이드 앱 푸시: FIREBASE_SERVICE_ACCOUNT = 서비스 계정 JSON 파일 경로 (없으면 꺼짐)
push.fcm = fcmFromEnv(db);
// AI API 키(ANTHROPIC_API_KEY 또는 GEMINI_API_KEY)가 있을 때만 앱 안에서 바로 리포트
const ai = aiFromEnv(process.env);
if (ai) console.log(`[ai] ${ai.name} 사용`);
// 비밀번호 로그인: APP_PASSWORD가 있을 때만
const auth = AuthService.fromEnv(dataDir);
if (!auth && !['localhost', '127.0.0.1', '::1'].includes(host)) {
  console.warn(`[auth] APP_PASSWORD가 없어서 로그인 없이 ${host}:${port}에 열려요. 외부에 공개할 땐 꼭 설정하세요`);
}
// 빌드된 웹앱이 있으면 같은 포트에서 서비스 (npm run build 후)
const webDir = process.env.WEB_DIR ?? fileURLToPath(new URL('../../web/dist', import.meta.url));
const app = await buildApp({
  provider,
  trading,
  watchlists: new WatchlistService(db),
  alerts: new AlertService(db),
  push,
  achievements: new AchievementService({ trading }),
  replay: new ReplayStore(db),
  orderBook,
  ai,
  backup,
  auth,
  webDir: existsSync(join(webDir, 'index.html')) ? webDir : undefined,
  trustProxy: process.env.TRUST_PROXY === '1',
  // LOG_LEVEL=warn 이면 요청마다 남는 로그를 줄임 (폰 서버처럼 저장공간이 작을 때)
  logger: process.env.LOG_LEVEL ? { level: process.env.LOG_LEVEL } : true,
});
await app.listen({ port, host });

const shutdown = async () => {
  clearInterval(corporateTimer);
  trading.stop();
  backup?.stop();
  provider.stop();
  store?.stop();
  await app.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
