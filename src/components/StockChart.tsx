import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
} from "lightweight-charts";
import type {
  IChartApi,
  IRange,
  ISeriesApi,
  LogicalRange,
  MouseEventParams,
  SeriesMarker,
  Time,
  UTCTimestamp,
} from "lightweight-charts";
import { OptionTradeMarkerOverlay } from "@/components/OptionTradeMarkerOverlay";
import type { OptionTradeOverlayEntry } from "@/lib/optionTradeMarkers";
import { optionPairMarkerColor } from "@/lib/optionTradeColors";
import type { CandlestickBar, LineSeriesPoint, TradeRecord } from "@/types/market";
import type { ChartIndicatorConfig } from "@/lib/chartIndicators";
import {
  BOLL_LINE_COLORS,
  BOLL_LINE_KEYS,
  MA_LINE_COLORS,
  MA_LINE_KEYS,
  indicatorConfigsLayoutKey,
  lineIndicatorDisplayLabel,
} from "@/lib/chartIndicators";
import {
  barListTimeKey,
  barTimeLookupKey,
  formatChartTimeWithWeekday,
  formatOhlcPrice,
  formatVolume,
} from "@/lib/klinePeriod";
import "./StockChart.css";

type ChangeTone = "up" | "down" | "flat" | "na";

/** 涨跌额：固定两位小数 */
function formatHoverChange(amount: number | null | undefined): { text: string; tone: ChangeTone } {
  if (amount == null || Number.isNaN(amount)) {
    return { text: "—", tone: "na" };
  }
  if (amount === 0) {
    return { text: "0.00", tone: "flat" };
  }
  const absStr = Math.abs(amount).toFixed(2);
  const text = amount > 0 ? `+${absStr}` : `-${absStr}`;
  return {
    text,
    tone: amount > 0 ? "up" : "down",
  };
}

function formatHoverChangePercent(pct: number | null | undefined): { text: string; tone: ChangeTone } {
  if (pct == null || Number.isNaN(pct)) {
    return { text: "—", tone: "na" };
  }
  if (pct === 0) {
    return { text: "0.00%", tone: "flat" };
  }
  const sign = pct > 0 ? "+" : "";
  return {
    text: `${sign}${Math.abs(pct).toFixed(2)}%`,
    tone: pct > 0 ? "up" : "down",
  };
}

export interface StockChartProps {
  chartKey: string;
  bars: CandlestickBar[];
  /** 线系指标，如 ma5、bollUpper */
  indicators?: Record<string, LineSeriesPoint[]>;
  indicatorConfigs: ChartIndicatorConfig[];
  /** 旧版 canvas 标记；若设置了 {@link optionOverlayEntries} 则忽略 */
  trades?: TradeRecord[];
  optionOverlayEntries?: OptionTradeOverlayEntry[];
  highlightedOptionTradeId?: number | null;
  onOptionOverlayHover?: (tradeId: number | null) => void;
  defaultVisibleBarCount?: number;
  loadOlderTriggerBars?: number;
  hasMoreOlder?: boolean;
  loadingOlder?: boolean;
  onLoadOlder?: () => void;
}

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

function isOhlcPoint(
  data: unknown,
): data is { open: number; high: number; low: number; close: number } {
  if (!data || typeof data !== "object") return false;
  const o = data as Record<string, unknown>;
  return (
    typeof o.open === "number" &&
    typeof o.high === "number" &&
    typeof o.low === "number" &&
    typeof o.close === "number"
  );
}

function isSingleValueData(data: unknown): data is { value: number } {
  return (
    !!data &&
    typeof data === "object" &&
    typeof (data as { value?: unknown }).value === "number"
  );
}

interface HoverChip {
  label: string;
  text: string;
  color?: string;
}

interface HoverIndicatorRow {
  id: string;
  title: string;
  chips: HoverChip[];
}

interface HoverOverlayState {
  time: string;
  ohlc: { open: number; high: number; low: number; close: number };
  volumeText: string;
  changeText: string;
  changeTone: ChangeTone;
  changePercentText: string;
  changePercentTone: ChangeTone;
  indicatorRows: HoverIndicatorRow[];
}

export function StockChart({
  chartKey,
  bars,
  indicators = {},
  indicatorConfigs,
  trades,
  optionOverlayEntries,
  highlightedOptionTradeId = null,
  onOptionOverlayHover,
  defaultVisibleBarCount = 96,
  loadOlderTriggerBars = 14,
  hasMoreOlder = false,
  loadingOlder = false,
  onLoadOlder,
}: StockChartProps) {
  const chartLayerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick", Time> | null>(null);
  const chartKeyRef = useRef<string>("");
  const layoutKeyRef = useRef<string>("");
  const initialRangeDoneRef = useRef(false);
  const lastHeadTimeRef = useRef<string | null>(null);
  const lastBarsLenRef = useRef(0);
  const loadOlderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMoreOlderRef = useRef(hasMoreOlder);
  const loadingOlderRef = useRef(loadingOlder);
  const onLoadOlderRef = useRef(onLoadOlder);
  const loadOlderTriggerRef = useRef(loadOlderTriggerBars);
  const volumeByBarKeyRef = useRef<Map<string, number>>(new Map());
  const firstTradeDateByBarKeyRef = useRef<Map<string, string>>(new Map());
  const changeByBarKeyRef = useRef<
    Map<string, { change: number | null; changePercent: number | null }>
  >(new Map());
  const lineSeriesByKeyRef = useRef<Map<string, ISeriesApi<"Line", Time>>>(new Map());
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram", Time> | null>(null);
  const indicatorConfigsRef = useRef<ChartIndicatorConfig[]>(indicatorConfigs);

  const [hoverOverlay, setHoverOverlay] = useState<HoverOverlayState | null>(null);

  indicatorConfigsRef.current = indicatorConfigs;

  useEffect(() => {
    return () => {
      if (loadOlderTimerRef.current) {
        clearTimeout(loadOlderTimerRef.current);
      }
      chartRef.current?.remove();
      chartRef.current = null;
      candleRef.current = null;
      lineSeriesByKeyRef.current.clear();
      volumeSeriesRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    hasMoreOlderRef.current = hasMoreOlder;
    loadingOlderRef.current = loadingOlder;
    onLoadOlderRef.current = onLoadOlder;
    loadOlderTriggerRef.current = loadOlderTriggerBars;

    const volMap = new Map<string, number>();
    const ftMap = new Map<string, string>();
    const chMap = new Map<string, { change: number | null; changePercent: number | null }>();
    for (const b of bars) {
      const k = barListTimeKey(b.time);
      if (b.volume != null && Number.isFinite(b.volume)) {
        volMap.set(k, b.volume);
      }
      if (b.firstTradeDate != null && b.firstTradeDate.trim() !== "") {
        ftMap.set(k, b.firstTradeDate.trim());
      }
      chMap.set(k, {
        change: b.change != null && Number.isFinite(b.change) ? b.change : null,
        changePercent:
          b.changePercent != null && Number.isFinite(b.changePercent) ? b.changePercent : null,
      });
    }
    volumeByBarKeyRef.current = volMap;
    firstTradeDateByBarKeyRef.current = ftMap;
    changeByBarKeyRef.current = chMap;

    if (bars.length === 0) {
      chartRef.current?.remove();
      chartRef.current = null;
      candleRef.current = null;
      lineSeriesByKeyRef.current.clear();
      volumeSeriesRef.current = null;
      chartKeyRef.current = "";
      layoutKeyRef.current = "";
      initialRangeDoneRef.current = false;
      lastHeadTimeRef.current = null;
      lastBarsLenRef.current = 0;
      setHoverOverlay(null);
      return;
    }

    const container = rootRef.current;
    if (!container) {
      return;
    }

    const ind = indicators;
    const dataKey = [...MA_LINE_KEYS, ...BOLL_LINE_KEYS]
      .filter((k) => ind[k]?.length)
      .join(",");
    const layoutKey = `${chartKey}|${indicatorConfigsLayoutKey(indicatorConfigs)}|${dataKey}`;

    const keyChanged = chartKeyRef.current !== chartKey;
    if (keyChanged) {
      chartRef.current?.remove();
      chartRef.current = null;
      candleRef.current = null;
      lineSeriesByKeyRef.current.clear();
      volumeSeriesRef.current = null;
      chartKeyRef.current = chartKey;
      layoutKeyRef.current = "";
      initialRangeDoneRef.current = false;
      lastHeadTimeRef.current = null;
      lastBarsLenRef.current = 0;
    }

    let chart = chartRef.current;
    if (!chart) {
      chart = createChart(container, {
        layout: {
          background: { type: ColorType.Solid, color: "#131722" },
          textColor: "#d1d4dc",
        },
        grid: {
          vertLines: { color: "#2b2b43" },
          horzLines: { color: "#2b2b43" },
        },
        crosshair: {
          mode: CrosshairMode.MagnetOHLC,
          vertLine: { labelBackgroundColor: "#2b2b43" },
          horzLine: { labelBackgroundColor: "#2b2b43" },
        },
        rightPriceScale: { borderColor: "#2b2b43" },
        timeScale: { borderColor: "#2b2b43" },
        autoSize: true,
      });
      chartRef.current = chart;

      const candle = chart.addSeries(CandlestickSeries, {
        upColor: "#ef5350",
        downColor: "#26a69a",
        borderVisible: false,
        wickUpColor: "#ef5350",
        wickDownColor: "#26a69a",
      });
      candleRef.current = candle;

      const onCrosshair = (param: MouseEventParams<Time>) => {
        if (!param.point || param.time === undefined) {
          setHoverOverlay(null);
          return;
        }
        const c = candleRef.current;
        if (!c) {
          setHoverOverlay(null);
          return;
        }
        const rawC = param.seriesData.get(c);
        if (!isOhlcPoint(rawC)) {
          setHoverOverlay(null);
          return;
        }
        const lk = barTimeLookupKey(param.time);
        const volFromBar =
          lk != null ? volumeByBarKeyRef.current.get(lk) : undefined;
        const firstTrade =
          lk != null ? firstTradeDateByBarKeyRef.current.get(lk) : undefined;
        const chFromBar =
          lk != null ? changeByBarKeyRef.current.get(lk) : undefined;
        const chFmt = formatHoverChange(chFromBar?.change ?? null);
        const chPctFmt = formatHoverChangePercent(chFromBar?.changePercent ?? null);

        const cfgs = indicatorConfigsRef.current;
        const maOn = cfgs.find((x) => x.type === "ma")?.enabled;
        const bollOn = cfgs.find((x) => x.type === "boll")?.enabled;

        const indicatorRows: HoverIndicatorRow[] = [];

        if (maOn) {
          const chips: HoverChip[] = [];
          for (const key of MA_LINE_KEYS) {
            const s = lineSeriesByKeyRef.current.get(key);
            if (!s) continue;
            const raw = param.seriesData.get(s);
            if (!isSingleValueData(raw)) continue;
            chips.push({
              label: lineIndicatorDisplayLabel(key),
              text: formatOhlcPrice(raw.value),
              color: MA_LINE_COLORS[key],
            });
          }
          if (chips.length > 0) {
            indicatorRows.push({ id: "ma", title: "MA（均线）", chips });
          }
        }

        if (bollOn) {
          const chips: HoverChip[] = [];
          for (const key of BOLL_LINE_KEYS) {
            const s = lineSeriesByKeyRef.current.get(key);
            if (!s) continue;
            const raw = param.seriesData.get(s);
            if (!isSingleValueData(raw)) continue;
            chips.push({
              label: lineIndicatorDisplayLabel(key),
              text: formatOhlcPrice(raw.value),
              color: BOLL_LINE_COLORS[key],
            });
          }
          if (chips.length > 0) {
            indicatorRows.push({ id: "boll", title: "BOLL（布林带）", chips });
          }
        }

        const timeLabel = firstTrade
          ? formatChartTimeWithWeekday(firstTrade)
          : formatChartTimeWithWeekday(param.time);
        setHoverOverlay({
          time: timeLabel,
          ohlc: {
            open: rawC.open,
            high: rawC.high,
            low: rawC.low,
            close: rawC.close,
          },
          volumeText: formatVolume(volFromBar),
          changeText: chFmt.text,
          changeTone: chFmt.tone,
          changePercentText: chPctFmt.text,
          changePercentTone: chPctFmt.tone,
          indicatorRows,
        });
      };
      chart.subscribeCrosshairMove(onCrosshair);

      const onLogicalRange = (range: LogicalRange | null) => {
        if (!range || !onLoadOlderRef.current) {
          return;
        }
        if (!hasMoreOlderRef.current || loadingOlderRef.current) {
          return;
        }
        const th = loadOlderTriggerRef.current;
        if (range.from > th + 2) {
          return;
        }
        if (loadOlderTimerRef.current) {
          clearTimeout(loadOlderTimerRef.current);
        }
        loadOlderTimerRef.current = setTimeout(() => {
          loadOlderTimerRef.current = null;
          onLoadOlderRef.current?.();
        }, 280);
      };
      chart.timeScale().subscribeVisibleLogicalRangeChange(onLogicalRange);
    }

    const candle = candleRef.current!;
    const candleData = bars.map((b) => ({
      time: toChartTime(b.time),
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
    }));

    const prevHead = lastHeadTimeRef.current;
    const newHead = bars[0]?.time ?? null;
    const prevLen = lastBarsLenRef.current;
    let prepended = false;
    let added = 0;
    if (
      prevHead &&
      newHead &&
      bars.length > prevLen &&
      newHead.localeCompare(prevHead) < 0
    ) {
      prepended = true;
      const idx = bars.findIndex((b) => b.time === prevHead);
      added = idx >= 0 ? idx : bars.length - prevLen;
    }

    let savedVisibleTime: IRange<Time> | null = null;
    let savedLogical: LogicalRange | null = null;
    if (prepended && chart) {
      const lr = chart.timeScale().getVisibleLogicalRange();
      savedLogical = lr != null ? { from: lr.from, to: lr.to } : null;
      savedVisibleTime = chart.timeScale().getVisibleRange();
    }

    candle.setData(candleData);

    const useOverlay = (optionOverlayEntries?.length ?? 0) > 0;
    const markers: SeriesMarker<Time>[] = useOverlay
      ? []
      : (trades ?? []).map((tr) => {
          const buy = tr.side === "buy";
          const pid = tr.pairId;
          const color =
            pid != null ? optionPairMarkerColor(pid) : buy ? "#26a69a" : "#ef5350";
          return {
            time: toChartTime(tr.time),
            position: buy ? "belowBar" : "aboveBar",
            color,
            shape: buy ? "arrowUp" : "arrowDown",
            text: tr.label ?? (buy ? "买" : "卖"),
          };
        });
    createSeriesMarkers(candle, markers);

    const volCfg = indicatorConfigs.find((c) => c.type === "volume");
    const maCfg = indicatorConfigs.find((c) => c.type === "ma");
    const bollCfg = indicatorConfigs.find((c) => c.type === "boll");
    const needSecondPane = indicatorConfigs.some(
      (c) => c.enabled && c.pane === "sub",
    );
    const hasVolSub = Boolean(volCfg?.enabled && volCfg.pane === "sub");
    const hasMaSub = Boolean(maCfg?.enabled && maCfg.pane === "sub");
    const hasBollSub = Boolean(bollCfg?.enabled && bollCfg.pane === "sub");
    const subLinesNeedOverlayScale =
      hasVolSub && (hasMaSub || hasBollSub);

    if (layoutKeyRef.current !== layoutKey) {
      layoutKeyRef.current = layoutKey;
      for (const s of lineSeriesByKeyRef.current.values()) {
        chart!.removeSeries(s);
      }
      lineSeriesByKeyRef.current.clear();
      if (volumeSeriesRef.current) {
        chart!.removeSeries(volumeSeriesRef.current);
        volumeSeriesRef.current = null;
      }
      while (chart!.panes().length > 1) {
        chart!.removePane(chart!.panes().length - 1);
      }
      if (needSecondPane) {
        chart!.addPane();
      }

      if (volCfg?.enabled) {
        const pane = volCfg.pane === "sub" ? 1 : 0;
        if (pane === 0) {
          const vol = chart!.addSeries(
            HistogramSeries,
            {
              priceScaleId: "vol-overlay",
              priceFormat: { type: "volume" },
              color: "#26a69a",
            },
            0,
          );
          volumeSeriesRef.current = vol;
          chart!.priceScale("vol-overlay", 0).applyOptions({
            scaleMargins: { top: 0.82, bottom: 0 },
          });
        } else {
          const vol = chart!.addSeries(
            HistogramSeries,
            {
              priceFormat: { type: "volume" },
              color: "#26a69a",
            },
            1,
          );
          volumeSeriesRef.current = vol;
        }
      }

      if (maCfg?.enabled) {
        const pane = maCfg.pane === "sub" ? 1 : 0;
        const priceScaleId =
          pane === 1 && subLinesNeedOverlayScale ? "sub-lines" : undefined;
        for (const key of MA_LINE_KEYS) {
          if (!ind[key]?.length) continue;
          const line = chart!.addSeries(
            LineSeries,
            {
              color: MA_LINE_COLORS[key] ?? "#888",
              lineWidth: key === "ma20" ? 2 : 1,
              priceLineVisible: false,
              lastValueVisible: false,
              ...(priceScaleId ? { priceScaleId } : {}),
            },
            pane,
          );
          lineSeriesByKeyRef.current.set(key, line);
        }
      }

      if (bollCfg?.enabled) {
        const pane = bollCfg.pane === "sub" ? 1 : 0;
        const priceScaleId =
          pane === 1 && subLinesNeedOverlayScale ? "sub-lines" : undefined;
        for (const key of BOLL_LINE_KEYS) {
          if (!ind[key]?.length) continue;
          const line = chart!.addSeries(
            LineSeries,
            {
              color: BOLL_LINE_COLORS[key] ?? "#aaa",
              lineWidth: 1,
              priceLineVisible: false,
              lastValueVisible: false,
              ...(priceScaleId ? { priceScaleId } : {}),
            },
            pane,
          );
          lineSeriesByKeyRef.current.set(key, line);
        }
      }

      if (subLinesNeedOverlayScale) {
        chart!.priceScale("right", 1).applyOptions({
          scaleMargins: { top: 0.52, bottom: 0.06 },
        });
        chart!.priceScale("sub-lines", 1).applyOptions({
          scaleMargins: { top: 0.06, bottom: 0.44 },
        });
      }
    }

    const histData = bars.map((b) => ({
      time: toChartTime(b.time),
      value: b.volume != null && Number.isFinite(b.volume) ? b.volume : 0,
      color:
        b.close >= b.open
          ? "rgba(239, 83, 80, 0.55)"
          : "rgba(38, 166, 154, 0.55)",
    }));
    if (volumeSeriesRef.current) {
      volumeSeriesRef.current.setData(histData);
    }

    for (const [key, series] of lineSeriesByKeyRef.current) {
      const pts = ind[key];
      if (pts?.length) {
        series.setData(
          pts.map((p) => ({ time: toChartTime(p.time), value: p.value })),
        );
      } else {
        series.setData([]);
      }
    }

    if (!initialRangeDoneRef.current) {
      const n = bars.length;
      const vis = Math.min(defaultVisibleBarCount, n);
      chart!.timeScale().setVisibleLogicalRange({
        from: Math.max(0, n - vis),
        to: n - 1,
      });
      initialRangeDoneRef.current = true;
    } else if (prepended) {
      const ts = chart!.timeScale();
      const n = bars.length;
      const restore = () => {
        if (savedLogical && added > 0) {
          let from = savedLogical.from + added;
          let to = savedLogical.to + added;
          if (n > 0) {
            const maxI = n - 1;
            if (to > maxI) {
              const shift = to - maxI;
              to = maxI;
              from = Math.max(0, from - shift);
            }
            if (from < 0) {
              const shift = -from;
              from = 0;
              to = Math.min(maxI, to + shift);
            }
          }
          ts.setVisibleLogicalRange({ from, to });
        } else if (savedVisibleTime) {
          ts.setVisibleRange(savedVisibleTime);
        }
      };
      restore();
      requestAnimationFrame(() => {
        restore();
        requestAnimationFrame(restore);
      });
    }

    lastHeadTimeRef.current = newHead;
    lastBarsLenRef.current = bars.length;
  }, [
    chartKey,
    bars,
    indicators,
    indicatorConfigs,
    trades,
    optionOverlayEntries,
    defaultVisibleBarCount,
  ]);

  if (bars.length === 0) {
    return <div className="stock-chart stock-chart--empty">暂无 K 线数据</div>;
  }

  return (
    <div className="stock-chart-wrap">
      {loadingOlder ? (
        <div className="stock-chart__loading-older" aria-live="polite">
          加载更早…
        </div>
      ) : null}
      {hoverOverlay ? (
        <>
          <div className="stock-chart__hover-ohlc-vol" aria-live="polite">
            <div className="stock-chart__hover-ohlc-vol-time">{hoverOverlay.time}</div>
            <div className="stock-chart__ohlc-vol-stack" title="开高低收">
              <div className="stock-chart__ohlc-vol-line">
                <span className="stock-chart__ohlc-vol-k">开</span>
                <span>{formatOhlcPrice(hoverOverlay.ohlc.open)}</span>
              </div>
              <div className="stock-chart__ohlc-vol-line">
                <span className="stock-chart__ohlc-vol-k">高</span>
                <span>{formatOhlcPrice(hoverOverlay.ohlc.high)}</span>
              </div>
              <div className="stock-chart__ohlc-vol-line">
                <span className="stock-chart__ohlc-vol-k">低</span>
                <span>{formatOhlcPrice(hoverOverlay.ohlc.low)}</span>
              </div>
              <div className="stock-chart__ohlc-vol-line">
                <span className="stock-chart__ohlc-vol-k">收</span>
                <span>{formatOhlcPrice(hoverOverlay.ohlc.close)}</span>
              </div>
              <div className="stock-chart__ohlc-vol-line">
                <span className="stock-chart__ohlc-vol-k">涨跌额</span>
                <span
                  className={`stock-chart__ohlc-vol-line-v stock-chart__ohlc-vol-line-v--${hoverOverlay.changeTone}`}
                >
                  {hoverOverlay.changeText}
                </span>
              </div>
              <div className="stock-chart__ohlc-vol-line">
                <span className="stock-chart__ohlc-vol-k">涨跌幅</span>
                <span
                  className={`stock-chart__ohlc-vol-line-v stock-chart__ohlc-vol-line-v--${hoverOverlay.changePercentTone}`}
                >
                  {hoverOverlay.changePercentText}
                </span>
              </div>
            </div>
            <div className="stock-chart__ohlc-vol-line stock-chart__ohlc-vol-line--vol">
              <span className="stock-chart__ohlc-vol-k">成交量</span>
              <span>{hoverOverlay.volumeText}</span>
            </div>
          </div>
          {hoverOverlay.indicatorRows.length > 0 ? (
            <div className="stock-chart__hover-indicators" aria-live="polite">
              {hoverOverlay.indicatorRows.map((row) => (
                <div key={row.id} className="stock-chart__indicator-row">
                  <span className="stock-chart__indicator-row-name">{row.title}</span>
                  <span className="stock-chart__indicator-row-values">
                    {row.chips.map((ch, idx) => (
                      <span
                        key={`${row.id}-${ch.label}-${idx}`}
                        className="stock-chart__indicator-chip"
                        style={
                          ch.color
                            ? { borderLeft: `3px solid ${ch.color}` }
                            : undefined
                        }
                      >
                        <span className="stock-chart__indicator-chip-k">{ch.label}</span>
                        <span className="stock-chart__indicator-chip-v">{ch.text}</span>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      <div ref={chartLayerRef} className="stock-chart__layer">
        <div ref={rootRef} className="stock-chart" />
        {optionOverlayEntries && optionOverlayEntries.length > 0 ? (
          <OptionTradeMarkerOverlay
            chartKey={chartKey}
            chartRef={chartRef}
            seriesRef={candleRef}
            containerRef={chartLayerRef}
            bars={bars}
            entries={optionOverlayEntries}
            highlightedOptionTradeId={highlightedOptionTradeId}
            onOptionOverlayHover={onOptionOverlayHover}
          />
        ) : null}
      </div>
    </div>
  );
}
