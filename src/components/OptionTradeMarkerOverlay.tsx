import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, Time, UTCTimestamp } from "lightweight-charts";
import { barListTimeKey } from "@/lib/klinePeriod";
import { optionPairMarkerColor } from "@/lib/optionTradeColors";
import type { OptionTradeOverlayEntry } from "@/lib/optionTradeMarkers";
import type { CandlestickBar } from "@/types/market";
import "./OptionTradeMarkerOverlay.css";

const LINE_HEIGHT = 15;
const STACK_GAP = 2;

/** 标签下沿与蜡烛最高价的间距：从最小起试，直到不与任何蜡烛像素盒相交 */
const MIN_LABEL_GAP_PX = 4;
const LABEL_GAP_STEP_PX = 3;
const MAX_LABEL_GAP_PX = 560;

type GroupLayout = {
  key: string;
  /** 与蜡烛时间轴对齐的中心 x */
  x: number;
  yHigh: number;
  top: number;
  stackH: number;
  items: OptionTradeOverlayEntry[];
};

type AxisRect = { L: number; R: number; T: number; B: number };

function toChartTime(t: string): Time {
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    return t;
  }
  const ms = Date.parse(t);
  if (!Number.isNaN(ms)) {
    return Math.floor(ms / 1000) as UTCTimestamp;
  }
  return t;
}

function rectsOverlap(a: AxisRect, b: AxisRect): boolean {
  return !(a.R < b.L || a.L > b.R || a.B < b.T || a.T > b.B);
}

/** 估算标签簇半宽（px），用于与其它蜡烛做相交判断 */
function estimateGroupHalfWidth(items: OptionTradeOverlayEntry[]): number {
  let maxChars = 6;
  for (const it of items) {
    maxChars = Math.max(maxChars, it.label.length);
  }
  const w = Math.min(168, Math.max(76, maxChars * 6.8 + 44));
  return w / 2;
}

/**
 * 当前图上每根 K 的像素包围盒（与柱体+影线范围一致，用于避免标签压住蜡烛）。
 */
function buildCandlePixelRects(
  chart: IChartApi,
  series: ISeriesApi<"Candlestick", Time>,
  bars: CandlestickBar[],
): AxisRect[] {
  type Row = { x: number; yHigh: number; yLow: number };
  const rows: Row[] = [];
  for (const b of bars) {
    const t = toChartTime(b.time);
    const x = chart.timeScale().timeToCoordinate(t);
    const yHigh = series.priceToCoordinate(b.high);
    const yLow = series.priceToCoordinate(b.low);
    if (x == null || yHigh == null || yLow == null) {
      continue;
    }
    if (Number.isNaN(yHigh) || Number.isNaN(yLow)) {
      continue;
    }
    const top = Math.min(yHigh, yLow);
    const bot = Math.max(yHigh, yLow);
    rows.push({ x, yHigh: top, yLow: bot });
  }
  if (rows.length === 0) {
    return [];
  }
  rows.sort((a, b) => a.x - b.x);
  const out: AxisRect[] = [];
  for (let i = 0; i < rows.length; i++) {
    const leftDist = i > 0 ? rows[i]!.x - rows[i - 1]!.x : Number.POSITIVE_INFINITY;
    const rightDist = i < rows.length - 1 ? rows[i + 1]!.x - rows[i]!.x : Number.POSITIVE_INFINITY;
    const halfW = Math.max(3, Math.min(leftDist, rightDist) * 0.42);
    const { x, yHigh, yLow } = rows[i]!;
    out.push({
      L: x - halfW,
      R: x + halfW,
      T: yHigh,
      B: yLow,
    });
  }
  return out;
}

/** 标签始终在柱时间线上方；竖直距离取最小可行值，使标签矩形不与任一蜡烛盒相交 */
function computeLabelTop(
  x: number,
  yHigh: number,
  stackH: number,
  labelHalfW: number,
  candleRects: AxisRect[],
): number {
  for (let gap = MIN_LABEL_GAP_PX; gap <= MAX_LABEL_GAP_PX; gap += LABEL_GAP_STEP_PX) {
    const top = yHigh - gap - stackH;
    const labelRect: AxisRect = {
      L: x - labelHalfW,
      R: x + labelHalfW,
      T: top,
      B: top + stackH,
    };
    let ok = true;
    for (const c of candleRects) {
      if (rectsOverlap(labelRect, c)) {
        ok = false;
        break;
      }
    }
    if (ok) {
      return top;
    }
  }
  return yHigh - MAX_LABEL_GAP_PX - stackH;
}

function tradeIdsInGroup(g: GroupLayout): Set<number> {
  return new Set(g.items.map((it) => it.tradeId));
}

/** 两簇是否来自不同期权笔（无共同 tradeId） */
function isDifferentPair(a: GroupLayout, b: GroupLayout): boolean {
  const sa = tradeIdsInGroup(a);
  const sb = tradeIdsInGroup(b);
  for (const id of sa) {
    if (sb.has(id)) {
      return false;
    }
  }
  return true;
}

function labelRectForGroup(g: GroupLayout): AxisRect {
  const hw = estimateGroupHalfWidth(g.items);
  return {
    L: g.x - hw,
    R: g.x + hw,
    T: g.top,
    B: g.top + g.stackH,
  };
}

/**
 * 交易日很近时，不同笔的标签可能叠在一起：按日期排序后，只抬高「时间更晚」的那一簇，直到与较早的异笔标签不重叠。
 */
function resolveDifferentPairLabelOverlap(groups: GroupLayout[]): GroupLayout[] {
  if (groups.length <= 1) {
    return groups;
  }
  const out = groups.map((g) => ({ ...g }));
  const MAX_ITER = 4000;
  let iter = 0;
  let changed = true;
  while (changed && iter++ < MAX_ITER) {
    changed = false;
    const order = out
      .map((_, i) => i)
      .sort((a, b) => out[a]!.key.localeCompare(out[b]!.key));
    for (let jj = 1; jj < order.length; jj++) {
      const j = order[jj]!;
      const gj = out[j]!;
      for (let ii = 0; ii < jj; ii++) {
        const i = order[ii]!;
        const gi = out[i]!;
        if (!isDifferentPair(gi, gj)) {
          continue;
        }
        if (rectsOverlap(labelRectForGroup(gi), labelRectForGroup(gj))) {
          out[j] = { ...gj, top: gj.top - LABEL_GAP_STEP_PX };
          changed = true;
          break;
        }
      }
    }
  }
  return out;
}

type PairSegment = {
  tradeId: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
};

type Props = {
  chartKey: string;
  chartRef: React.RefObject<IChartApi | null>;
  seriesRef: React.RefObject<ISeriesApi<"Candlestick", Time> | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  bars: CandlestickBar[];
  entries: OptionTradeOverlayEntry[];
  highlightedOptionTradeId: number | null;
  onOptionOverlayHover?: (tradeId: number | null) => void;
};

export function OptionTradeMarkerOverlay({
  chartKey,
  chartRef,
  seriesRef,
  containerRef,
  bars,
  entries,
  highlightedOptionTradeId,
  onOptionOverlayHover,
}: Props) {
  const [groups, setGroups] = useState<GroupLayout[]>([]);
  const [pairSegments, setPairSegments] = useState<PairSegment[]>([]);
  const [localHoverId, setLocalHoverId] = useState<number | null>(null);
  const [roTick, setRoTick] = useState(0);
  const rafRef = useRef(0);

  const effectiveHighlight = highlightedOptionTradeId ?? localHoverId;

  useLayoutEffect(() => {
    if (entries.length === 0) {
      setGroups([]);
      setPairSegments([]);
      return;
    }

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        const chart = chartRef.current;
        const series = seriesRef.current;
        if (!chart || !series) {
          return;
        }

        const eff = highlightedOptionTradeId ?? localHoverId;

        const barByKey = new Map<string, CandlestickBar>();
        for (const b of bars) {
          barByKey.set(barListTimeKey(b.time), b);
        }

        const groupMap = new Map<string, OptionTradeOverlayEntry[]>();
        for (const e of entries) {
          const k = barListTimeKey(e.barTime);
          const arr = groupMap.get(k) ?? [];
          arr.push(e);
          groupMap.set(k, arr);
        }

        const candleRects = buildCandlePixelRects(chart, series, bars);
        const nextGroups: GroupLayout[] = [];
        for (const [, list] of groupMap) {
          // 同一根 K：按「一对」分组——先 tradeId，再组内买→卖，避免买/买、卖/卖挤在一起
          list.sort((a, b) => {
            if (a.tradeId !== b.tradeId) {
              return a.tradeId - b.tradeId;
            }
            if (a.side !== b.side) {
              return a.side === "buy" ? -1 : 1;
            }
            return 0;
          });
          const bar = barByKey.get(barListTimeKey(list[0]!.barTime));
          if (!bar) {
            continue;
          }
          const t = toChartTime(bar.time);
          const x = chart.timeScale().timeToCoordinate(t);
          if (x === null || x === undefined) {
            continue;
          }
          const yHigh = series.priceToCoordinate(bar.high);
          if (yHigh === null || Number.isNaN(yHigh)) {
            continue;
          }
          const stackH = list.length * LINE_HEIGHT + Math.max(0, list.length - 1) * STACK_GAP;
          const labelHalfW = estimateGroupHalfWidth(list);
          const top = computeLabelTop(x, yHigh, stackH, labelHalfW, candleRects);
          nextGroups.push({
            key: barListTimeKey(bar.time),
            x,
            yHigh,
            top,
            stackH,
            items: list,
          });
        }
        setGroups(resolveDifferentPairLabelOverlap(nextGroups));

        const byTrade = new Map<
          number,
          { buy?: { x: number; y: number }; sell?: { x: number; y: number } }
        >();
        for (const e of entries) {
          const bar = barByKey.get(barListTimeKey(e.barTime));
          if (!bar) {
            continue;
          }
          const tt = toChartTime(bar.time);
          const x = chart.timeScale().timeToCoordinate(tt);
          const y = series.priceToCoordinate(bar.close);
          if (x === null || y === null || Number.isNaN(y)) {
            continue;
          }
          const slot = byTrade.get(e.tradeId) ?? {};
          if (e.side === "buy") {
            slot.buy = { x, y };
          } else {
            slot.sell = { x, y };
          }
          byTrade.set(e.tradeId, slot);
        }

        const segments: PairSegment[] = [];
        if (eff != null) {
          const p = byTrade.get(eff);
          if (p?.buy && p?.sell) {
            segments.push({
              tradeId: eff,
              x1: p.buy.x,
              y1: p.buy.y,
              x2: p.sell.x,
              y2: p.sell.y,
              color: optionPairMarkerColor(eff),
            });
          }
        }
        setPairSegments(segments);
      });
    });

    return () => cancelAnimationFrame(rafRef.current);
  }, [
    bars,
    entries,
    chartRef,
    seriesRef,
    containerRef,
    highlightedOptionTradeId,
    localHoverId,
    roTick,
  ]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    const ro = new ResizeObserver(() => setRoTick((n) => n + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef]);

  useEffect(() => {
    const ch = chartRef.current;
    if (!ch || entries.length === 0) {
      return;
    }
    const ts = ch.timeScale();
    const bump = () => setRoTick((n) => n + 1);
    ts.subscribeVisibleLogicalRangeChange(bump);
    ts.subscribeVisibleTimeRangeChange(bump);
    return () => {
      ts.unsubscribeVisibleLogicalRangeChange(bump);
      ts.unsubscribeVisibleTimeRangeChange(bump);
    };
  }, [chartKey, chartRef, entries.length]);

  const onEnterLabel = (tradeId: number) => {
    setLocalHoverId(tradeId);
    onOptionOverlayHover?.(tradeId);
  };

  const onLeaveStack = (e: React.MouseEvent<HTMLDivElement>) => {
    const rel = e.relatedTarget as Node | null;
    if (rel && e.currentTarget.contains(rel)) {
      return;
    }
    setLocalHoverId(null);
    onOptionOverlayHover?.(null);
  };

  if (entries.length === 0) {
    return null;
  }

  return (
    <div className="ot-overlay" aria-hidden>
      <svg className="ot-overlay__svg" width="100%" height="100%">
        {pairSegments.map((s) => (
          <line
            key={`pair-${s.tradeId}`}
            x1={s.x1}
            y1={s.y1}
            x2={s.x2}
            y2={s.y2}
            stroke={s.color}
            strokeWidth={2}
            strokeOpacity={0.88}
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {effectiveHighlight != null
          ? groups.map((g) => {
              const showVline =
                g.items.some((i) => i.tradeId === effectiveHighlight);
              if (!showVline) {
                return null;
              }
              const y1 = g.top + g.stackH;
              const y2 = g.yHigh;
              if (y2 <= y1) {
                return null;
              }
              const col = optionPairMarkerColor(effectiveHighlight);
              const x = g.x;
              /** 标签底到蜡烛高点一条竖线（与柱同一时间轴） */
              return (
                <line
                  key={`vline-${g.key}`}
                  x1={x}
                  y1={y1}
                  x2={x}
                  y2={y2}
                  stroke={col}
                  strokeWidth={1}
                  strokeOpacity={0.72}
                  strokeDasharray="3 4"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })
          : null}
      </svg>
      {groups.map((g) => {
        const groupActive =
          effectiveHighlight == null ||
          g.items.some((i) => i.tradeId === effectiveHighlight);
        return (
          <div
            key={g.key}
            className="ot-overlay__cluster"
            style={{
              left: g.x,
              top: g.top,
              opacity: groupActive ? 1 : 0.28,
            }}
          >
            <div className="ot-overlay__stack" onMouseLeave={onLeaveStack}>
              {g.items.map((it) => {
                const hi = effectiveHighlight === it.tradeId;
                /** 同一根 K 多笔时：只高亮当前 tradeId，同簇其它记录压暗 */
                const tagMuted =
                  effectiveHighlight != null &&
                  groupActive &&
                  it.tradeId !== effectiveHighlight;
                const col = optionPairMarkerColor(it.tradeId);
                return (
                  <div
                    key={`${it.tradeId}-${it.side}-${it.label}`}
                    className={
                      hi
                        ? "ot-overlay__tag ot-overlay__tag--active"
                        : tagMuted
                          ? "ot-overlay__tag ot-overlay__tag--muted"
                          : "ot-overlay__tag"
                    }
                    style={{
                      borderColor: col,
                      color: col,
                    }}
                    onMouseEnter={() => onEnterLabel(it.tradeId)}
                  >
                    {it.label}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
