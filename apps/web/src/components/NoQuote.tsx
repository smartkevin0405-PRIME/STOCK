import type { StockInfo } from '@stock/shared';
import { useState } from 'react';
import { account, useAccount } from '../lib/account';
import { api } from '../lib/api';
import { formatMoney, formatPrice } from '../lib/format';
import { describeFill } from '../lib/notify';
import { toast } from '../lib/toast';
import { Card, Empty, SubPage } from './Layout';

/** 시세를 못 받는 종목 화면. 목록에서 빠진 보유 종목이면 마지막 가격으로 정리할 수 있음 */
export function NoQuote({ stock }: { stock: StockInfo }) {
  const acct = useAccount();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const position = acct?.positions.find((p) => p.code === stock.code);
  const sellable = acct?.sellable[stock.code] ?? 0;
  const price = acct?.lastPrices?.[stock.code] ?? position?.avgPrice ?? 0;

  const sell = async () => {
    setBusy(true);
    try {
      const res = await api.placeOrder({ code: stock.code, side: 'sell', type: 'market', qty: sellable });
      if (res.fill) toast(describeFill(res.fill, stock), 'info', `fill:${res.order.id}`);
      await account.refresh();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <SubPage title={stock.nameKo}>
      <Card>
        <Empty
          title="지금 시세가 없어요"
          desc={stock.unlisted ? '상장폐지되거나 종목코드가 바뀌어 종목 목록에서 빠진 것 같아요' : '시세가 들어오면 바로 보여드릴게요'}
        />
      </Card>
      {position && (
        <Card>
          <p className="text-sm text-sub">{position.qty.toLocaleString()}주 보유</p>
          <p className="text-xl font-bold">{formatMoney(price * position.qty, stock.currency)}</p>
          <p className="mt-1 text-xs text-sub">
            마지막으로 확인된 가격 {formatPrice(price, stock.currency)} · 평균단가 {formatPrice(position.avgPrice, stock.currency)}
          </p>
          {stock.unlisted && sellable > 0 && (
            <button
              disabled={busy}
              onClick={() => (confirming ? void sell() : setConfirming(true))}
              className="mt-4 w-full rounded-2xl bg-down py-4 font-bold text-white disabled:opacity-40"
            >
              {busy ? '주문 중…' : confirming ? `${sellable.toLocaleString()}주 모두 판매할게요` : '마지막 가격으로 정리하기'}
            </button>
          )}
        </Card>
      )}
    </SubPage>
  );
}
