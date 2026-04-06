/**
 * Align these with your Java REST DTOs when the API is ready.
 * `time` should match what Lightweight Charts expects for the bar period
 * (e.g. `YYYY-MM-DD` for daily, or Unix seconds for intraday — keep one convention).
 */
export type BarTime = string;

export interface CandlestickBar {
  time: BarTime;
  /** 周/月/季：周期内首个交易日（十字线时间）；日线通常无 */
  firstTradeDate?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  /** 相对上一根收盘涨跌额（后端算好）；窗口内第一根常为 null */
  change?: number | null;
  /** 相对上一根收盘涨跌幅（%） */
  changePercent?: number | null;
}

export type TradeSide = "buy" | "sell";

export interface TradeRecord {
  time: BarTime;
  side: TradeSide;
  price: number;
  quantity?: number;
  label?: string;
  /**
   * 同一笔合约/记录（如期权表 id）的买与卖共用，用于图表同色配对；
   * 多条记录合并到同一标记时可为空。
   */
  pairId?: number;
}

export interface LineSeriesPoint {
  time: BarTime;
  value: number;
}
