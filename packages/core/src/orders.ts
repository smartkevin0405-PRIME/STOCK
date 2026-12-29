import type { Cash, OrderSide, OrderType, Position, Quote, StockInfo } from '@stock/shared';
import type { TradingConfig } from './config';
import { DEFAULT_CONFIG } from './config';
import { calcCosts } from './fees';
import { marketFillPrice } from './matching';
import { roundMoney } from './money';
import { isValidTick, priceLimits, quoteForNextOrder, tickSize } from './tick';

export interface OrderRequest {
  stock: StockInfo;
  side: OrderSide;
  type: OrderType;
  qty: number;
  limitPrice?: number;
}

export interface OrderContext {
  quote: Quote;
  cash: Cash;
  position?: Position;
  /** 이미 걸어둔 매도 주문 수량 (중복 매도 방지) */
  pendingSellQty?: number;
  /** 이미 걸어둔 매수 주문에 묶인 금액 (해당 통화) */
  pendingBuyAmount?: number;
  config?: TradingConfig;
  /** 지금 장이 열려 있는지 (기본 true). 닫혀 있으면 상·하한가를 다음 장 기준으로 검사 */
  marketOpen?: boolean;
}

export interface OrderEstimate {
  price: number;
  amount: number;
  commission: number;
  tax: number;
  /** 매수: 빠져나갈 돈, 매도: 들어올 돈 */
  total: number;
  currency: StockInfo['currency'];
}

export type OrderRejectCode =
  | 'INVALID_QTY'
  | 'INVALID_PRICE'
  | 'INVALID_TICK'
  | 'PRICE_LIMIT'
  | 'INSUFFICIENT_CASH'
  | 'INSUFFICIENT_QTY';

export type OrderValidation =
  | { ok: true; estimate: OrderEstimate }
  | { ok: false; code: OrderRejectCode; message: string; estimate?: OrderEstimate };

function fmt(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

/** 가격 × 수량 → 수수료·세금까지 더한 예상 금액 */
export function estimateOrder(stock: StockInfo, side: OrderSide, price: number, qty: number, config: TradingConfig = DEFAULT_CONFIG): OrderEstimate {
  const { currency, market, kind } = stock;
  const amount = roundMoney(price * qty, currency, 'round');
  const { commission, tax } = calcCosts(market, side, amount, config, kind);
  const total = roundMoney(side === 'buy' ? amount + commission : amount - commission - tax, currency, 'round');
  return { price, amount, commission, tax, total, currency };
}

/** 지금 돈(available, 해당 통화)으로 살 수 있는 최대 수량. 시장가는 실제 체결될 가격(호가단위 올림 포함) 기준 */
export function maxBuyQty(
  req: { stock: StockInfo; type: OrderType; limitPrice?: number },
  ctx: { quote: Quote; available: number; config?: TradingConfig; marketOpen?: boolean },
): number {
  const config = ctx.config ?? DEFAULT_CONFIG;
  const { stock } = req;
  const price =
    req.type === 'limit'
      ? (req.limitPrice ?? 0)
      : marketFillPrice(stock.market, 'buy', quoteForNextOrder(ctx.quote, ctx.marketOpen ?? true), config, stock.kind);
  if (!(price > 0) || !(ctx.available > 0)) return 0;
  const fits = (qty: number) => estimateOrder(stock, 'buy', price, qty, config).total <= ctx.available + 1e-9;
  let qty = Math.floor(ctx.available / price);
  // 수수료만큼 넘치면 비율로 한 번에 줄이고, 반올림 오차는 1주씩 맞춤
  if (!fits(qty)) qty = Math.floor(ctx.available / (price * (1 + (stock.market === 'KR' ? config.krCommissionRate : config.usCommissionRate))));
  while (qty > 0 && !fits(qty)) qty--;
  while (fits(qty + 1)) qty++;
  return qty;
}

/** 주문 전 확인: 수량·호가단위·가격제한폭·잔고 검사 + 예상 금액 계산 */
export function validateOrder(req: OrderRequest, ctx: OrderContext): OrderValidation {
  const config = ctx.config ?? DEFAULT_CONFIG;
  const { stock, side, type, qty } = req;
  const { market, kind, currency } = stock;
  const quote = quoteForNextOrder(ctx.quote, ctx.marketOpen ?? true);

  if (!Number.isInteger(qty) || qty <= 0) {
    return { ok: false, code: 'INVALID_QTY', message: '수량은 1주 이상 정수로 입력해주세요' };
  }

  let price: number;
  if (type === 'limit') {
    const limit = req.limitPrice;
    if (limit === undefined || !(limit > 0)) {
      return { ok: false, code: 'INVALID_PRICE', message: '주문 가격을 입력해주세요' };
    }
    if (!isValidTick(market, limit, kind)) {
      return {
        ok: false,
        code: 'INVALID_TICK',
        message: `호가단위에 맞지 않는 가격이에요 (이 가격대 호가단위: ${fmt(tickSize(market, limit, kind))})`,
      };
    }
    const limits = priceLimits(market, quote.prevClose, config.krPriceLimitRate, kind);
    if (limits && (limit > limits.upper || limit < limits.lower)) {
      return {
        ok: false,
        code: 'PRICE_LIMIT',
        message: `가격제한폭을 벗어났어요 (상한가 ${fmt(limits.upper)} / 하한가 ${fmt(limits.lower)})`,
      };
    }
    price = limit;
  } else {
    price = marketFillPrice(market, side, quote, config, kind);
  }

  const estimate = estimateOrder(stock, side, price, qty, config);
  const { total } = estimate;

  if (side === 'buy') {
    const available = ctx.cash[currency] - (ctx.pendingBuyAmount ?? 0);
    if (total > available + 1e-9) {
      return {
        ok: false,
        code: 'INSUFFICIENT_CASH',
        message: currency === 'USD' ? '달러가 부족해요. 먼저 환전해주세요' : '주문가능금액이 부족해요',
        estimate,
      };
    }
  } else {
    const sellable = (ctx.position?.qty ?? 0) - (ctx.pendingSellQty ?? 0);
    if (qty > sellable) {
      return { ok: false, code: 'INSUFFICIENT_QTY', message: `매도 가능 수량이 부족해요 (가능: ${Math.max(0, sellable)}주)`, estimate };
    }
  }

  return { ok: true, estimate };
}
