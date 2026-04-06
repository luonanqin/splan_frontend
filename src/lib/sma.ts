import type { CandlestickBar, LineSeriesPoint } from "@/types/market";

/** 与后端 {@code buildMa} 一致：按收盘价简单移动平均 */
export function computeSmaFromBars(bars: CandlestickBar[], period: number): LineSeriesPoint[] {
  if (bars.length < period) {
    return [];
  }
  const out: LineSeriesPoint[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = 0; j < period; j++) {
      sum += bars[i - j]!.close;
    }
    const v = Math.round((sum * 100) / period) / 100;
    out.push({ time: bars[i]!.time, value: v });
  }
  return out;
}

export function mergeCandlestickBarsAsc(olderChunk: CandlestickBar[], current: CandlestickBar[]): CandlestickBar[] {
  const m = new Map<string, CandlestickBar>();
  for (const b of olderChunk) {
    m.set(b.time, b);
  }
  for (const b of current) {
    m.set(b.time, b);
  }
  return Array.from(m.values()).sort((a, b) => a.time.localeCompare(b.time));
}
