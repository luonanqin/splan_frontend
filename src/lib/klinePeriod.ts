import type { Time, BusinessDay } from "lightweight-charts";
import type { CandlestickBar } from "@/types/market";

function parseBarTimeMs(time: string): number | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(time)) {
    return Date.parse(`${time}T12:00:00Z`);
  }
  const ms = Date.parse(time);
  return Number.isNaN(ms) ? null : ms;
}

/** Map backend interval tokens to a short Chinese label. */
export function intervalTokenToLabel(token: string | undefined): string | null {
  if (!token?.trim()) return null;
  const t = token.trim().toLowerCase().replace(/\s/g, "");
  const map: Record<string, string> = {
    "1d": "日 K",
    d: "日 K",
    day: "日 K",
    daily: "日 K",
    "1w": "周 K",
    w: "周 K",
    week: "周 K",
    weekly: "周 K",
    "1mo": "月 K",
    "1mth": "月 K",
    month: "月 K",
    monthly: "月 K",
    "60m": "60 分钟 K",
    "30m": "30 分钟 K",
    "15m": "15 分钟 K",
    "5m": "5 分钟 K",
    "1min": "1 分钟 K",
    "4h": "4 小时 K",
    "1h": "1 小时 K",
    "60min": "60 分钟 K",
    quarter: "季 K",
    "1q": "季 K",
    "3mo": "季 K",
    quarterly: "季 K",
  };
  if (map[t]) return map[t];
  const m = /^(\d+)m$/.exec(t);
  if (m) return `${m[1]} 分钟 K`;
  const h = /^(\d+)h$/.exec(t);
  if (h) return `${h[1]} 小时 K`;
  return null;
}

function median(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Guess bar period from timestamps when the API does not send an explicit interval. */
export function inferKlinePeriodLabel(bars: CandlestickBar[]): string {
  if (bars.length < 2) return "K 线";

  const hasClock = bars.some(
    (b) => /T\d{2}:\d{2}/.test(b.time) || /\d{4}-\d{2}-\d{2}\s+\d/.test(b.time),
  );
  const msList = bars.map((b) => parseBarTimeMs(b.time)).filter((x): x is number => x !== null);
  if (msList.length < 2) return "K 线";

  const gaps: number[] = [];
  for (let i = 1; i < msList.length; i++) {
    const g = msList[i]! - msList[i - 1]!;
    if (g > 0) gaps.push(g);
  }
  if (gaps.length === 0) return "K 线";

  gaps.sort((a, b) => a - b);
  const med = median(gaps);

  const hour = 3600000;
  const day = 86400000;

  if (hasClock || med < 1.8 * hour) {
    if (med < 90_000) return `${Math.max(1, Math.round(med / 60000))} 分钟 K`;
    if (med < 6 * hour) return `${Math.max(1, Math.round(med / hour))} 小时 K`;
    return "日内 K";
  }

  if (med < 4 * day) return "日 K";
  if (med < 14 * day) return "周 K";
  if (med < 45 * day) return "月 K";
  return "K 线";
}

export function resolveKlinePeriodLabel(
  bars: CandlestickBar[],
  apiToken?: string,
): string {
  return intervalTokenToLabel(apiToken) ?? inferKlinePeriodLabel(bars);
}

function isBusinessDay(t: Time): t is BusinessDay {
  return typeof t === "object" && t !== null && "year" in t && "month" in t && "day" in t;
}

/** 与 {@link CandlestickBar#time} 建索引时统一成 yyyy-MM-dd（尽量） */
export function barListTimeKey(barTimeString: string): string {
  const t = barTimeString.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    return t;
  }
  const ms = Date.parse(t);
  if (!Number.isNaN(ms)) {
    return new Date(ms).toISOString().slice(0, 10);
  }
  return t;
}

/** 十字线 {@param time} 与 bar 数据对齐的查找键 */
export function barTimeLookupKey(time: Time): string | null {
  if (typeof time === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(time)) {
      return time;
    }
    const ms = Date.parse(time);
    if (!Number.isNaN(ms)) {
      return new Date(ms).toISOString().slice(0, 10);
    }
    return null;
  }
  if (typeof time === "number") {
    return new Date(time * 1000).toISOString().slice(0, 10);
  }
  if (isBusinessDay(time)) {
    const mo = String(time.month).padStart(2, "0");
    const d = String(time.day).padStart(2, "0");
    return `${time.year}-${mo}-${d}`;
  }
  return null;
}

export function formatVolume(v: number | undefined | null): string {
  if (v == null || Number.isNaN(v)) {
    return "—";
  }
  const n = Math.round(v);
  if (n >= 1_000_000_000) {
    return `${(n / 1_000_000_000).toFixed(2)}B`;
  }
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(2)}M`;
  }
  if (n >= 1_000) {
    return `${(n / 1_000).toFixed(2)}K`;
  }
  return new Intl.NumberFormat("en-US").format(n);
}

export function formatChartTime(time: Time | undefined): string {
  if (time === undefined) return "";
  if (typeof time === "string") return time;
  if (typeof time === "number") {
    const d = new Date(time * 1000);
    return d.toISOString().replace("T", " ").slice(0, 19) + " UTC";
  }
  if (isBusinessDay(time)) {
    const m = String(time.month).padStart(2, "0");
    const d = String(time.day).padStart(2, "0");
    return `${time.year}-${m}-${d}`;
  }
  return String(time);
}

/** 本地日历日对应的星期（中文），用于十字光标；日期来自 K 线 bar.time，无需后端额外字段 */
function weekdayZhFromCalendarDate(d: Date): string {
  return new Intl.DateTimeFormat("zh-CN", { weekday: "long" }).format(d);
}

/**
 * 十字光标时间展示：在日期后附「星期一」…「星期日」（由 bar 的日期算出，不依赖后端）。
 */
export function formatChartTimeWithWeekday(time: Time | undefined): string {
  if (time === undefined) return "";
  if (typeof time === "string") {
    const t = time.trim();
    const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
    if (ymdMatch) {
      const y = Number(ymdMatch[1]);
      const mo = Number(ymdMatch[2]);
      const day = Number(ymdMatch[3]);
      const cal = new Date(y, mo - 1, day);
      const wk = weekdayZhFromCalendarDate(cal);
      if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
        return `${t} ${wk}`;
      }
      return `${t} · ${wk}`;
    }
    const ms = Date.parse(t);
    if (!Number.isNaN(ms)) {
      const d = new Date(ms);
      return `${t} · ${weekdayZhFromCalendarDate(d)}`;
    }
    return t;
  }
  if (typeof time === "number") {
    const d = new Date(time * 1000);
    return `${d.toISOString().replace("T", " ").slice(0, 19)} UTC ${weekdayZhFromCalendarDate(d)}`;
  }
  if (isBusinessDay(time)) {
    const m = String(time.month).padStart(2, "0");
    const d = String(time.day).padStart(2, "0");
    const ymd = `${time.year}-${m}-${d}`;
    const cal = new Date(time.year, time.month - 1, time.day);
    return `${ymd} ${weekdayZhFromCalendarDate(cal)}`;
  }
  return String(time);
}

export function formatOhlcPrice(n: number): string {
  const a = Math.abs(n);
  const digits = a >= 100 ? 2 : a >= 1 ? 4 : 6;
  return n.toFixed(digits);
}
