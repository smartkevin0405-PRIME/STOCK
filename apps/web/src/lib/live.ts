import type { AccountEvent, IndexQuote, Quote, ServerMessage } from '@stock/shared';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { API_BASE, api } from './api';
import { getAuthState, getToken } from './auth';

export type AlertMessage = Extract<ServerMessage, { type: 'alert' }>;
export type AchievementMessage = Extract<ServerMessage, { type: 'achievement' }>;

/** 서버는 지수를 3초마다 보냄 → 이만큼 아무것도 안 오면 끊긴 연결로 봄 (폰이 잠들었다 깨면 끊긴 걸 모를 수 있음) */
const SILENT_MS = 15_000;

/** 실시간 시세 저장소: WebSocket 하나로 화면에 보이는 종목만 구독 */
class LiveStore {
  private quotes = new Map<string, Quote>();
  private indices: IndexQuote[] = [];
  private listeners = new Set<() => void>();
  private counts = new Map<string, number>();
  private ws: WebSocket | undefined;
  private pending = false;
  private version = 0;
  private accountHandler: ((e: AccountEvent) => void) | undefined;
  private alertHandler: ((m: AlertMessage) => void) | undefined;
  private achievementHandler: ((m: AchievementMessage) => void) | undefined;
  private reconnectHandlers = new Set<() => void>();
  private lastMessageAt = 0;
  /** 연결이 끊겼거나 처음부터 실패한 적이 있음 → 다시 붙으면 놓친 내용을 새로 받아야 함 */
  private missed = false;
  private watching = false;
  connected = false;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getQuote = (code: string) => this.quotes.get(code);
  getIndices = () => this.indices;
  getConnected = () => this.connected;
  getVersion = () => this.version;

  /** 체결·주문 알림 받을 곳 (계좌 화면 갱신, 토스트) */
  onAccountEvent(handler: (e: AccountEvent) => void) {
    this.accountHandler = handler;
  }

  /** 가격 알림이 울렸을 때 (앱이 켜져 있으면 화면에도) */
  onAlert(handler: (m: AlertMessage) => void) {
    this.alertHandler = handler;
  }

  /** 업적·챌린지를 새로 달성했을 때 */
  onAchievement(handler: (m: AchievementMessage) => void) {
    this.achievementHandler = handler;
  }

  /** 끊겼다가 다시 연결됐을 때 (끊긴 사이의 체결·시세를 새로 받을 곳) */
  onReconnect(handler: () => void): () => void {
    this.reconnectHandlers.add(handler);
    return () => this.reconnectHandlers.delete(handler);
  }

  /** REST로 받은 시세 넣기 (더 최신 값이 있으면 무시) */
  seed(quote: Quote | null | undefined) {
    if (!quote) return;
    const cur = this.quotes.get(quote.code);
    if (cur && cur.timestamp >= quote.timestamp) return;
    this.quotes.set(quote.code, quote);
    this.emit();
  }

  seedIndices(indices: IndexQuote[]) {
    this.indices = indices;
    this.emit();
  }

  retain(code: string) {
    this.counts.set(code, (this.counts.get(code) ?? 0) + 1);
    this.syncSubscriptions();
    return () => {
      const n = (this.counts.get(code) ?? 1) - 1;
      if (n <= 0) this.counts.delete(code);
      else this.counts.set(code, n);
      this.syncSubscriptions();
    };
  }

  connect() {
    // 로그아웃 상태면 연결 안 함 (로그인하면 다시 연결)
    if (this.ws || getAuthState() === 'out') return;
    this.watchConnection();
    const base = API_BASE || window.location.origin;
    const token = getToken();
    // 브라우저 WebSocket은 헤더를 못 붙여서 주소에 토큰
    const url = base.replace(/^http/, 'ws') + '/ws' + (token ? `?token=${encodeURIComponent(token)}` : '');
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.lastMessageAt = Date.now();
      this.sendSubscriptions();
      this.emit();
      if (this.missed) this.catchUp();
      this.missed = false;
    };
    ws.onmessage = (e) => {
      this.lastMessageAt = Date.now();
      const msg = JSON.parse(String(e.data)) as ServerMessage;
      if (msg.type === 'quote') this.quotes.set(msg.quote.code, msg.quote);
      else if (msg.type === 'indices') this.indices = msg.indices;
      else if (msg.type === 'account') {
        const { type: _t, ...event } = msg;
        this.accountHandler?.(event as AccountEvent);
        return;
      } else if (msg.type === 'alert') {
        this.alertHandler?.(msg);
        return;
      } else if (msg.type === 'achievement') {
        this.achievementHandler?.(msg);
        return;
      }
      this.emit();
    };
    ws.onclose = () => {
      this.dropped();
      setTimeout(() => this.connect(), 2_000);
    };
  }

  private dropped() {
    this.connected = false;
    this.missed = true;
    this.ws = undefined;
    this.emit();
  }

  /** 놓친 내용 다시 받기: 보고 있는 종목 시세 + 등록된 곳(계좌 등) */
  private catchUp() {
    const codes = [...this.counts.keys()];
    for (let i = 0; i < codes.length; i += 100) {
      api.quotes(codes.slice(i, i + 100)).then(({ quotes }) => quotes.forEach((q) => this.seed(q)), () => undefined);
    }
    for (const h of [...this.reconnectHandlers]) h();
  }

  /** 조용히 끊긴 연결 찾기 + 앱으로 돌아왔을 때 새로고침 (한 번만 등록) */
  private watchConnection() {
    if (this.watching) return;
    this.watching = true;
    setInterval(() => {
      if (this.connected && Date.now() - this.lastMessageAt > SILENT_MS) this.restart();
    }, 5_000);
    window.addEventListener('online', () => {
      if (!this.connected) this.restart();
    });
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (this.connected && hiddenAt && Date.now() - hiddenAt > SILENT_MS) this.catchUp();
    });
  }

  /** 닫힘 신호를 기다리지 않고 바로 새로 연결 */
  private restart() {
    const ws = this.ws;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = null;
      ws.close();
    }
    this.dropped();
    this.connect();
  }

  /** 로그인·로그아웃 뒤 새 토큰으로 다시 연결 */
  reconnect() {
    this.ws?.close();
  }

  private syncSubscriptions() {
    if (this.pending) return;
    this.pending = true;
    queueMicrotask(() => {
      this.pending = false;
      this.sendSubscriptions();
    });
  }

  private sendSubscriptions() {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'subscribe', codes: [...this.counts.keys()] }));
    }
  }

  private emit() {
    this.version++;
    for (const l of this.listeners) l();
  }
}

export const live = new LiveStore();

/** 종목 실시간 시세. 화면에 있는 동안만 구독 */
export function useLiveQuote(code: string | undefined, initial?: Quote | null): Quote | undefined {
  useEffect(() => {
    if (!code) return;
    live.seed(initial);
    return live.retain(code);
  }, [code, initial]);
  return useSyncExternalStore(live.subscribe, () => (code ? live.getQuote(code) : undefined)) ?? initial ?? undefined;
}

/** 다시 연결될 때마다 커지는 숫자 (deps에 넣으면 그때 새로 불러옴) */
export function useReconnects(): number {
  const [n, setN] = useState(0);
  useEffect(() => live.onReconnect(() => setN((x) => x + 1)), []);
  return n;
}

export function useLiveIndices(): IndexQuote[] {
  return useSyncExternalStore(live.subscribe, live.getIndices);
}

export function useLiveConnected(): boolean {
  return useSyncExternalStore(live.subscribe, live.getConnected);
}

/** 시세가 바뀔 때마다 다시 그리기 (여러 종목을 한꺼번에 계산할 때) */
export function useLiveVersion(): number {
  return useSyncExternalStore(live.subscribe, live.getVersion);
}

/** 원/달러 환율 (지수 목록의 KRW=X) */
export function useUsdKrw(): number | undefined {
  return useLiveIndices().find((i) => i.symbol === 'KRW=X')?.price;
}
