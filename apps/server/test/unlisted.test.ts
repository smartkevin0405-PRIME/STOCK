import type { Quote, StockInfo } from '@stock/shared';
import { describe, expect, it } from 'vitest';
import { StockDirectory } from '../src/market/directory';
import { LiveProvider } from '../src/market/live';
import { FallbackSource, type QuoteSource } from '../src/market/sources';
import { openDb } from '../src/trading/db';
import { TradingService } from '../src/trading/service';
import { KR_OPEN, SAMSUNG } from './helpers';

const GONE: StockInfo = { code: '123450', market: 'KR', exchange: 'KOSDAQ', nameKo: '사라진회사', nameEn: '', currency: 'KRW' };
const ETF: StockInfo = { code: '069500', market: 'KR', exchange: 'KOSPI', nameKo: 'KODEX 200', nameEn: '', currency: 'KRW', kind: 'etf' };

function setup() {
  const prices = new Map([['123450', 10_000], ['005930', 70_000], ['069500', 36_485]]);
  const source: QuoteSource = {
    name: 'fake',
    delayMinutes: 0,
    fetchQuotes: async (stocks) =>
      stocks.flatMap((s): Quote[] => {
        const price = prices.get(s.code);
        return price ? [{ code: s.code, price, prevClose: price, volume: 0, change: 0, changeRate: 0, timestamp: 0 }] : [];
      }),
    fetchCandles: async () => [],
  };
  let now = KR_OPEN;
  const db = openDb(':memory:');
  const make = (stocks: StockInfo[]) => {
    const directory = new StockDirectory(stocks);
    const provider = new LiveProvider({
      directory,
      sources: { KR: new FallbackSource([source]), US: new FallbackSource([source]) },
      extras: { name: 'x', fetchIndices: async () => [], fetchUsdKrw: async () => 1_400 },
      now: () => now,
    });
    return { directory, provider, svc: new TradingService({ db, provider, now: () => now }) };
  };
  return { prices, make, setNow: (t: number) => (now = t) };
}

describe('종목 목록에서 빠진 보유 주식', () => {
  it('목록이 바뀌어도 이름이 남고, 시세가 있으면 그대로 매도', async () => {
    const { make } = setup();
    const { svc, directory, provider } = make([GONE, SAMSUNG]);
    await svc.placeOrder({ code: '123450', side: 'buy', type: 'market', qty: 10 });
    directory.replace([SAMSUNG]);
    expect(await provider.getStock('123450')).toMatchObject({ nameKo: '사라진회사', unlisted: true });
    expect((await provider.listStocks()).map((s) => s.code)).toEqual(['005930']); // 검색에는 안 나옴
    const { fill } = await svc.placeOrder({ code: '123450', side: 'sell', type: 'market', qty: 4 });
    expect(fill).toMatchObject({ price: 9_990, qty: 4 });
    // 다시 목록에 나오면 표시가 풀림
    directory.replace([GONE, SAMSUNG]);
    expect((await provider.getStock('123450'))?.unlisted).toBeUndefined();
  });

  it('서버를 다시 켜도, 시세가 끊겼으면 마지막 가격으로 바로 정리 (장 밖에도)', async () => {
    const { prices, make, setNow } = setup();
    const first = make([GONE, SAMSUNG]);
    await first.svc.placeOrder({ code: '123450', side: 'buy', type: 'market', qty: 10 });
    prices.set('123450', 8_000);
    setNow(KR_OPEN + 60_000);
    await first.svc.currentValue();
    prices.delete('123450');

    const { svc, provider } = make([SAMSUNG]);
    await svc.syncStocks();
    expect(await provider.getStock('123450')).toMatchObject({ nameKo: '사라진회사', unlisted: true });
    setNow(KR_OPEN + 10 * 3_600_000); // 장 마감 후
    await expect(svc.placeOrder({ code: '123450', side: 'buy', type: 'market', qty: 1 })).rejects.toThrow('시세');
    await expect(svc.placeOrder({ code: '123450', side: 'sell', type: 'limit', qty: 1, limitPrice: 9_000 })).rejects.toThrow('시장가로만');
    const { order, fill } = await svc.placeOrder({ code: '123450', side: 'sell', type: 'market', qty: 10 });
    expect(order.status).toBe('filled');
    expect(fill).toMatchObject({ price: 8_000, qty: 10 });
    expect(svc.view().positions).toEqual([]);
  });

  it('목록에 있는 종목은 시세가 없을 때 마지막 가격으로 못 팖', async () => {
    const { prices, make, setNow } = setup();
    const { svc, provider } = make([GONE]);
    await svc.placeOrder({ code: '123450', side: 'buy', type: 'market', qty: 1 });
    prices.delete('123450');
    provider['quotes'].clear();
    setNow(KR_OPEN + 60_000);
    await expect(svc.placeOrder({ code: '123450', side: 'sell', type: 'market', qty: 1 })).rejects.toThrow('시세를 불러오지 못했어요');
  });
});

describe('ETF 주문', () => {
  it('현재가 그대로 지정가 매수·매도, 거래세 0원', async () => {
    const { svc } = setup().make([ETF]);
    const buy = await svc.placeOrder({ code: '069500', side: 'buy', type: 'limit', qty: 10, limitPrice: 36_485 });
    expect(buy.fill).toMatchObject({ price: 36_485 });
    const sell = await svc.placeOrder({ code: '069500', side: 'sell', type: 'limit', qty: 10, limitPrice: 36_485 });
    expect(sell.fill).toMatchObject({ price: 36_485, tax: 0 });
  });
});
