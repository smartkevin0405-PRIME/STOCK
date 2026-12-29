import type { StockInfo } from '@stock/shared';

/** 종목 목록 (검색·종목 정보). M1 후반에 KRX·나스닥 종목 파일로 전체 목록 갱신 */
export class StockDirectory {
  private readonly byCode = new Map<string, StockInfo>();
  /** 내가 거래한 종목. 새 목록에 없어도 지우지 않음 */
  private readonly kept = new Map<string, StockInfo>();

  constructor(stocks: readonly StockInfo[] = []) {
    this.replace(stocks);
  }

  list(): StockInfo[] {
    return [...this.byCode.values()].filter((s) => !s.unlisted);
  }

  get(code: string): StockInfo | undefined {
    return this.byCode.get(code) ?? this.byCode.get(code.toUpperCase());
  }

  /** 없는 종목만 추가 (순위 목록에서 처음 보는 종목 등) */
  add(stock: StockInfo): StockInfo {
    const existing = this.get(stock.code);
    if (existing && !existing.unlisted) return existing;
    this.byCode.set(stock.code, stock);
    return stock;
  }

  /** 목록이 바뀌어도 계속 남겨둘 종목. 지금 목록에 없으면 unlisted로 추가 */
  keep(stock: StockInfo): void {
    this.kept.set(stock.code, stock);
    if (!this.byCode.has(stock.code)) this.byCode.set(stock.code, { ...stock, unlisted: true });
  }

  /** 전체 교체. 기존 별칭(한글명 등)과 keep한 종목은 유지 */
  replace(stocks: readonly StockInfo[]): void {
    const prev = new Map(this.byCode);
    this.byCode.clear();
    for (const s of stocks) {
      const old = prev.get(s.code);
      const aliases = [...new Set([...(old?.aliases ?? []), ...(s.aliases ?? [])])];
      this.byCode.set(s.code, { ...s, ...(aliases.length ? { aliases } : {}) });
    }
    for (const s of this.kept.values()) {
      if (!this.byCode.has(s.code)) this.byCode.set(s.code, { ...(prev.get(s.code) ?? s), unlisted: true });
    }
  }
}
