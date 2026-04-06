import type { CandlestickBar, LineSeriesPoint, TradeRecord } from "@/types/market";

/** Deterministic mock bars for UI development before the Java API exists. */
export function buildMockBars(count = 80, seed = 100): CandlestickBar[] {
  const bars: CandlestickBar[] = [];
  let close = seed;
  const start = new Date(Date.UTC(2024, 0, 2));
  for (let i = 0; i < count; i++) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    const t = d.toISOString().slice(0, 10);
    const drift = Math.sin(i / 7) * 0.8 + (i % 5 - 2) * 0.15;
    const open = close;
    close = Math.max(1, open + drift);
    const high = Math.max(open, close) + Math.random() * 0.6;
    const low = Math.min(open, close) - Math.random() * 0.6;
    bars.push({
      time: t,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: Math.round(1e6 + Math.random() * 5e5),
    });
  }
  return bars;
}

export function mockSma(bars: CandlestickBar[], period: number): LineSeriesPoint[] {
  const out: LineSeriesPoint[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = 0; j < period; j++) {
      sum += bars[i - j].close;
    }
    out.push({ time: bars[i].time, value: Number((sum / period).toFixed(2)) });
  }
  return out;
}

export function mockTrades(bars: CandlestickBar[]): TradeRecord[] {
  if (bars.length < 10) return [];
  const i1 = Math.floor(bars.length * 0.25);
  const i2 = Math.floor(bars.length * 0.55);
  return [
    {
      time: bars[i1].time,
      side: "buy",
      price: bars[i1].low,
      quantity: 100,
      label: "开仓",
    },
    {
      time: bars[i2].time,
      side: "sell",
      price: bars[i2].high,
      quantity: 100,
      label: "平仓",
    },
  ];
}
