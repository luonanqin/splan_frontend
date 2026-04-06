/** 与后端 {@code KLineController} 的 {@code interval} 参数一致 */
export type KlineInterval = "day" | "week" | "month" | "quarter";

export const KLINE_INTERVAL_OPTIONS: { value: KlineInterval; label: string }[] = [
  { value: "day", label: "日 K" },
  { value: "week", label: "周 K" },
  { value: "month", label: "月 K" },
  { value: "quarter", label: "季 K" },
];

const STORAGE_KEY = "splan-kline-interval";

export function readStoredKlineInterval(): KlineInterval {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === "day" || v === "week" || v === "month" || v === "quarter") {
      return v;
    }
  } catch {
    /* ignore */
  }
  return "day";
}

export function persistKlineInterval(v: KlineInterval): void {
  try {
    localStorage.setItem(STORAGE_KEY, v);
  } catch {
    /* ignore */
  }
}
