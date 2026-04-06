import { apiGet } from "./client";
import type { CandlestickBar, LineSeriesPoint, TradeRecord } from "@/types/market";

/** Matches Java {@code StockChartResponse}. */
export interface StockChartBundle {
  symbol: string;
  bars: CandlestickBar[];
  trades?: TradeRecord[];
  /** e.g. {@code ma20} from backend */
  indicators?: Record<string, LineSeriesPoint[]>;
  /**
   * Bar period from backend (any one may be set), e.g. {@code 1d}, {@code 1w}, {@code 15m}.
   * When absent, the chart infers from timestamps.
   */
  interval?: string;
  resolution?: string;
  timeframe?: string;
  barInterval?: string;
  /** 是否还可能向左加载更早数据 */
  hasMoreOlder?: boolean;
}

export function fetchSymbolList(): Promise<string[]> {
  return apiGet<string[]>("/api/stocks");
}

/**
 * `GET /api/stocks/{symbol}/chart?from=&to=&interval=&limit=&before=&computeMaPeriods=`
 */
export function fetchStockChartBundle(
  symbol: string,
  params?: {
    from?: string;
    to?: string;
    interval?: string;
    limit?: number;
    before?: string;
    /** 库表无列的长周期均线，如 [120,200]，对应后端逗号分隔 */
    computeMaPeriods?: number[];
  },
): Promise<StockChartBundle> {
  const q = new URLSearchParams();
  if (params?.from) q.set("from", params.from);
  if (params?.to) q.set("to", params.to);
  if (params?.interval) q.set("interval", params.interval);
  if (params?.limit != null) q.set("limit", String(params.limit));
  if (params?.before) q.set("before", params.before);
  if (params?.computeMaPeriods?.length) {
    q.set("computeMaPeriods", params.computeMaPeriods.join(","));
  }
  const qs = q.toString();
  const path = `/api/stocks/${encodeURIComponent(symbol)}/chart${qs ? `?${qs}` : ""}`;
  return apiGet<StockChartBundle>(path);
}
