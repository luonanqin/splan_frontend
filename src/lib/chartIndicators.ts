import type { LineSeriesPoint } from "@/types/market";

export type IndicatorPane = "main" | "sub";

/** 可配置的技术指标（K 线蜡烛固定为主图底层，不在此列） */
export type ConfigurableIndicatorType = "volume" | "ma" | "boll";

export interface ChartIndicatorConfig {
  type: ConfigurableIndicatorType;
  enabled: boolean;
  pane: IndicatorPane;
}

export const DEFAULT_CHART_INDICATORS: ChartIndicatorConfig[] = [
  { type: "volume", enabled: true, pane: "sub" },
  { type: "ma", enabled: true, pane: "main" },
  { type: "boll", enabled: true, pane: "main" },
];

/** v2：与股票代码无关的全局持久化键 */
export const CHART_INDICATORS_STORAGE_KEY = "splan_chart_indicators_v2";

const STORAGE_KEY_LEGACY = "splan_chart_indicators_v1";

/**
 * 将任意解析后的 JSON 规范为完整的三项指标配置（与代码/标的无关，仅 UI 偏好）。
 */
export function normalizeChartIndicators(parsed: unknown): ChartIndicatorConfig[] {
  if (!Array.isArray(parsed)) {
    return [...DEFAULT_CHART_INDICATORS];
  }
  const out: ChartIndicatorConfig[] = [];
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const o = row as Record<string, unknown>;
    const type = o.type;
    if (type !== "volume" && type !== "ma" && type !== "boll") continue;
    const pane = o.pane === "sub" ? "sub" : "main";
    out.push({
      type,
      enabled: Boolean(o.enabled),
      pane,
    });
  }
  if (out.length === 0) {
    return [...DEFAULT_CHART_INDICATORS];
  }
  const need = new Set<ConfigurableIndicatorType>(["volume", "ma", "boll"]);
  for (const c of out) need.delete(c.type);
  for (const t of need) {
    out.push(DEFAULT_CHART_INDICATORS.find((d) => d.type === t)!);
  }
  return out.sort(
    (a, b) =>
      DEFAULT_CHART_INDICATORS.findIndex((x) => x.type === a.type) -
      DEFAULT_CHART_INDICATORS.findIndex((x) => x.type === b.type),
  );
}

export function readStoredChartIndicators(): ChartIndicatorConfig[] {
  try {
    let raw = localStorage.getItem(CHART_INDICATORS_STORAGE_KEY);
    if (!raw) {
      raw = localStorage.getItem(STORAGE_KEY_LEGACY);
      if (raw) {
        try {
          localStorage.setItem(CHART_INDICATORS_STORAGE_KEY, raw);
        } catch {
          /* ignore */
        }
      }
    }
    if (!raw) {
      return [...DEFAULT_CHART_INDICATORS];
    }
    const parsed: unknown = JSON.parse(raw);
    return normalizeChartIndicators(parsed);
  } catch {
    return [...DEFAULT_CHART_INDICATORS];
  }
}

export function persistChartIndicators(configs: ChartIndicatorConfig[]): void {
  try {
    localStorage.setItem(CHART_INDICATORS_STORAGE_KEY, JSON.stringify(configs));
  } catch {
    /* ignore */
  }
}

export function indicatorConfigsLayoutKey(configs: ChartIndicatorConfig[]): string {
  return configs.map((c) => `${c.type}:${c.enabled ? 1 : 0}:${c.pane}`).join("|");
}

/** 后端 / 合并后的线系 key → 十字光标展示名 */
export function lineIndicatorDisplayLabel(key: string): string {
  switch (key) {
    case "bollUpper":
      return "BOLL上";
    case "bollMiddle":
      return "BOLL中";
    case "bollLower":
      return "BOLL下";
    default:
      if (key.startsWith("ma")) return key.toUpperCase();
      return key;
  }
}

/** 含库表均线与可选长周期（ma120/ma200 由后端 computeMaPeriods 现算） */
export const MA_LINE_KEYS = [
  "ma5",
  "ma10",
  "ma20",
  "ma30",
  "ma60",
  "ma120",
  "ma200",
] as const;
export type MaLineKey = (typeof MA_LINE_KEYS)[number];

export const BOLL_LINE_KEYS = ["bollUpper", "bollMiddle", "bollLower"] as const;

export const MA_LINE_COLORS: Record<string, string> = {
  ma5: "#ff9800",
  ma10: "#ab47bc",
  ma20: "#2962ff",
  ma30: "#26c6da",
  ma60: "#78909c",
  ma120: "#e91e63",
  ma200: "#8d6e63",
};

export const BOLL_LINE_COLORS: Record<string, string> = {
  bollUpper: "#ec407a",
  bollMiddle: "#ffee58",
  bollLower: "#66bb6a",
};

export function mergeLineSeriesAsc(
  olderChunk: LineSeriesPoint[],
  current: LineSeriesPoint[],
): LineSeriesPoint[] {
  const m = new Map<string, number>();
  for (const p of olderChunk) m.set(p.time, p.value);
  for (const p of current) m.set(p.time, p.value);
  return Array.from(m.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([time, value]) => ({ time, value }));
}

export function mergeIndicatorMaps(
  older: Record<string, LineSeriesPoint[]>,
  current: Record<string, LineSeriesPoint[]>,
): Record<string, LineSeriesPoint[]> {
  const keys = new Set([...Object.keys(older), ...Object.keys(current)]);
  const out: Record<string, LineSeriesPoint[]> = {};
  for (const k of keys) {
    out[k] = mergeLineSeriesAsc(older[k] ?? [], current[k] ?? []);
  }
  return out;
}
