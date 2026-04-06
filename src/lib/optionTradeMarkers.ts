import type { KlineInterval } from "@/lib/klineInterval";
import { barListTimeKey } from "@/lib/klinePeriod";
import type { CandlestickBar } from "@/types/market";
import type { OptionTradeRecord } from "@/types/optionTrade";

/** 单笔期权在图上的锚点（不合并，同一天多笔则多条竖排） */
export type OptionTradeOverlayEntry = {
  barTime: string;
  tradeId: number;
  side: "buy" | "sell";
  label: string;
};

/** 比较 yyyy-MM-dd */
function cmpYmd(a: string, b: string): number {
  return a.localeCompare(b);
}

/**
 * 将期权记录中的日历日对齐到当前周期下某根 K 的 {@link CandlestickBar#time}。
 * - 日线：与 bar 的交易日一致。
 * - 周/月/季：落在 [firstTradeDate, time] 区间内则锚到该根 K（time 为周期末交易日）。
 */
export function findBarTimeForOptionDate(
  bars: CandlestickBar[],
  tradeDateYmd: string,
  interval: KlineInterval,
): string | null {
  const td = tradeDateYmd.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(td) || bars.length === 0) {
    return null;
  }

  if (interval === "day") {
    for (const b of bars) {
      if (barListTimeKey(b.time) === td) {
        return b.time;
      }
    }
    return null;
  }

  for (const b of bars) {
    const end = barListTimeKey(b.time);
    const first = b.firstTradeDate?.trim();
    if (first && /^\d{4}-\d{2}-\d{2}$/.test(first)) {
      if (cmpYmd(td, first) >= 0 && cmpYmd(td, end) <= 0) {
        return b.time;
      }
    } else if (td === end) {
      return b.time;
    }
  }
  return null;
}

function shortStrikeLabel(tr: OptionTradeRecord): string {
  const r = tr.optionRight === "put" ? "P" : "C";
  const s = Number(tr.strikePrice);
  const strike = Number.isFinite(s) ? s.toFixed(2) : String(tr.strikePrice);
  return `${r}${strike}`;
}

/**
 * 生成期权 HTML 标注层数据（不合并同一根 K 上的多笔，便于竖排与逐笔高亮）。
 */
export function buildOptionTradeOverlayEntries(
  bars: CandlestickBar[],
  trades: OptionTradeRecord[],
  interval: KlineInterval,
): OptionTradeOverlayEntry[] {
  const sortedIds = [...new Set(trades.map((t) => t.id))].sort((a, b) => a - b);
  const pairOrder = new Map<number, number>();
  sortedIds.forEach((id, i) => pairOrder.set(id, i + 1));

  const out: OptionTradeOverlayEntry[] = [];
  for (const tr of trades) {
    const slug = shortStrikeLabel(tr);
    const ord = pairOrder.get(tr.id);
    const prefix = ord != null ? `${ord}·` : "";

    const buyT = findBarTimeForOptionDate(bars, tr.buyDate, interval);
    if (buyT) {
      out.push({
        barTime: buyT,
        tradeId: tr.id,
        side: "buy",
        label: `${prefix}买${slug}`,
      });
    }

    const sd = tr.sellDate?.trim();
    if (sd) {
      const sellT = findBarTimeForOptionDate(bars, sd, interval);
      if (sellT) {
        out.push({
          barTime: sellT,
          tradeId: tr.id,
          side: "sell",
          label: `${prefix}卖${slug}`,
        });
      }
    }
  }
  return out;
}
