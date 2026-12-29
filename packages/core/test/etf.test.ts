import type { StockInfo } from '@stock/shared';
import { describe, expect, it } from 'vitest';
import { calcCosts, isValidTick, marketFillPrice, maxBuyQty, priceLimits, tickSize, tryFill, validateOrder } from '../src';
import { APPLE, SAMSUNG, order, quote } from './fixtures';

const KODEX: StockInfo = { code: '069500', market: 'KR', exchange: 'KOSPI', nameKo: 'KODEX 200', nameEn: '', currency: 'KRW', kind: 'etf' };

describe('국내 ETF·ETN 규칙', () => {
  it('호가단위: 2,000원 미만 1원, 이상 5원', () => {
    expect(tickSize('KR', 1_999, 'etf')).toBe(1);
    expect(tickSize('KR', 2_000, 'etf')).toBe(5);
    expect(tickSize('KR', 120_000, 'etn')).toBe(5);
    expect(isValidTick('KR', 36_485, 'etf')).toBe(true);
    expect(isValidTick('KR', 36_485)).toBe(false);
    expect(priceLimits('KR', 36_485, 0.3, 'etf')).toEqual({ upper: 47_430, lower: 25_540 });
    expect(marketFillPrice('KR', 'buy', quote('069500', 36_485), undefined, 'etf')).toBe(36_505);
  });

  it('거래세 없음', () => {
    expect(calcCosts('KR', 'sell', 1_000_000, undefined, 'etf')).toEqual({ commission: 150, tax: 0 });
    const f = tryFill({ order: order({ code: '069500', side: 'sell', type: 'limit', qty: 10, limitPrice: 36_485 }), quote: quote('069500', 36_485), marketOpen: true, mode: 'resting', kind: 'etf' });
    expect(f).toMatchObject({ price: 36_485, tax: 0 });
  });

  it('현재가 지정가 주문이 거부되지 않음', () => {
    const r = validateOrder({ stock: KODEX, side: 'buy', type: 'limit', qty: 1, limitPrice: 36_485 }, { quote: quote('069500', 36_485), cash: { KRW: 1_000_000, USD: 0 } });
    expect(r.ok).toBe(true);
  });
});

describe('최대 구매 수량', () => {
  const buyable = (stock: StockInfo, price: number, available: number, type: 'market' | 'limit' = 'market') => {
    const q = quote(stock.code, price);
    const qty = maxBuyQty({ stock, type, limitPrice: price }, { quote: q, available });
    const check = (n: number) => validateOrder({ stock, side: 'buy', type, qty: n, limitPrice: price }, { quote: q, cash: { KRW: available, USD: available } }).ok;
    return { qty, ok: check(qty), more: check(qty + 1) };
  };

  it('어느 가격대든 최대 수량은 살 수 있고, 1주 더는 못 삼', () => {
    for (const price of [500, 1_999, 2_000, 2_005, 3_335, 4_995, 7_770, 19_990, 49_950, 70_000, 350_000]) {
      for (const type of ['market', 'limit'] as const) {
        expect(buyable(SAMSUNG, price, 10_000_000, type), `${type} ${price}`).toMatchObject({ ok: true, more: false });
      }
    }
    for (const price of [0.85, 12.34, 200]) expect(buyable(APPLE, price, 5_000)).toMatchObject({ ok: true, more: false });
  });

  it('돈이 없거나 가격이 없으면 0', () => {
    expect(buyable(SAMSUNG, 70_000, 0).qty).toBe(0);
    expect(buyable(SAMSUNG, 70_000, 50_000).qty).toBe(0);
    expect(maxBuyQty({ stock: SAMSUNG, type: 'limit', limitPrice: 0 }, { quote: quote('005930', 70_000), available: 1_000 })).toBe(0);
  });
});

describe('장 마감 후 주문의 상·하한가', () => {
  // 어제 70,000 → 오늘 +20% 84,000 마감. 다음 장 상한가는 84,000 기준
  const q = quote('005930', 84_000, 70_000);
  const at = (limitPrice: number, marketOpen: boolean) =>
    validateOrder({ stock: SAMSUNG, side: 'buy', type: 'limit', qty: 1, limitPrice }, { quote: q, cash: { KRW: 10_000_000, USD: 0 }, marketOpen });

  it('닫혀 있으면 오늘 종가 기준', () => {
    expect(at(100_000, false).ok).toBe(true);
    expect(at(100_000, true)).toMatchObject({ ok: false, code: 'PRICE_LIMIT' });
    expect(at(55_000, false)).toMatchObject({ ok: false, code: 'PRICE_LIMIT' });
    expect(at(55_000, true).ok).toBe(true);
  });
});
