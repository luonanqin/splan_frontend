import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { OptionTradePanel } from "@/components/OptionTradePanel";
import { StockChart } from "@/components/StockChart";
import { SymbolField } from "@/components/SymbolField";
import { fetchOptionTrades } from "@/api/optionTradeApi";
import { fetchStockChartBundle, fetchSymbolList } from "@/api/stockApi";
import {
  KLINE_INTERVAL_OPTIONS,
  persistKlineInterval,
  readStoredKlineInterval,
  type KlineInterval,
} from "@/lib/klineInterval";
import { buildOptionTradeOverlayEntries } from "@/lib/optionTradeMarkers";
import { resolveKlinePeriodLabel } from "@/lib/klinePeriod";
import {
  CHART_INDICATORS_STORAGE_KEY,
  DEFAULT_CHART_INDICATORS,
  mergeIndicatorMaps,
  normalizeChartIndicators,
  persistChartIndicators,
  readStoredChartIndicators,
  type ChartIndicatorConfig,
  type ConfigurableIndicatorType,
} from "@/lib/chartIndicators";
import { computeSmaFromBars, mergeCandlestickBarsAsc } from "@/lib/sma";
import type { OptionTradeRecord } from "@/types/optionTrade";
import type { CandlestickBar, LineSeriesPoint } from "@/types/market";
import "./App.css";

const INITIAL_BAR_LIMIT = 300;
const OLDER_CHUNK_LIMIT = 100;

const LONG_MA_STORAGE_KEY = "splan_long_ma_v1";
const SYMBOL_INPUT_ID = "symbol-input";

function readLongMa(): { ma120: boolean; ma200: boolean } {
  try {
    const raw = localStorage.getItem(LONG_MA_STORAGE_KEY);
    if (raw) {
      const o = JSON.parse(raw) as { ma120?: unknown; ma200?: unknown };
      return { ma120: Boolean(o.ma120), ma200: Boolean(o.ma200) };
    }
  } catch {
    /* ignore */
  }
  return { ma120: false, ma200: false };
}

function App() {
  const [symbolInput, setSymbolInput] = useState("");
  /** 已提交加载 K 线的代码（回车或点选）；输入过程中不变，避免频繁请求后端 */
  const [committedSymbol, setCommittedSymbol] = useState("");
  const [klineInterval, setKlineInterval] = useState<KlineInterval>(readStoredKlineInterval);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [bars, setBars] = useState<CandlestickBar[]>([]);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [periodLabel, setPeriodLabel] = useState("K 线");
  const [loading, setLoading] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chartIndicators, setChartIndicators] = useState<ChartIndicatorConfig[]>(() =>
    readStoredChartIndicators(),
  );
  const [apiIndicators, setApiIndicators] = useState<Record<string, LineSeriesPoint[]>>({});
  /** 库表无 ma120/ma200 列时，默认不展示；勾选后随 K 线请求带上 computeMaPeriods 由后端计算 */
  const [longMa, setLongMa] = useState(readLongMa);
  const [optionTrades, setOptionTrades] = useState<OptionTradeRecord[]>([]);
  const [tableHoverTradeId, setTableHoverTradeId] = useState<number | null>(null);
  const [chartHoverTradeId, setChartHoverTradeId] = useState<number | null>(null);

  const chartKey = useMemo(
    () => `${committedSymbol.trim().toUpperCase()}|${klineInterval}`,
    [committedSymbol, klineInterval],
  );

  const computeMaPeriodsArray = useMemo(() => {
    const a: number[] = [];
    if (longMa.ma120) a.push(120);
    if (longMa.ma200) a.push(200);
    return a;
  }, [longMa]);

  const chartOverlayEntries = useMemo(
    () => buildOptionTradeOverlayEntries(bars, optionTrades, klineInterval),
    [bars, optionTrades, klineInterval],
  );

  const highlightedOptionTradeId = chartHoverTradeId ?? tableHoverTradeId;

  const displayIndicators = useMemo(() => {
    const base: Record<string, LineSeriesPoint[]> = { ...apiIndicators };
    for (const p of [5, 10, 20, 30, 60] as const) {
      const k = `ma${p}`;
      if (!base[k]?.length) {
        base[k] = computeSmaFromBars(bars, p);
      }
    }
    if (!longMa.ma120) delete base.ma120;
    if (!longMa.ma200) delete base.ma200;
    return base;
  }, [bars, apiIndicators, longMa]);

  const committedSymbolRef = useRef(committedSymbol);
  const klineIntervalRef = useRef(klineInterval);
  const barsRef = useRef(bars);
  const hasMoreOlderRef = useRef(hasMoreOlder);
  const loadingOlderRef = useRef(loadingOlder);
  const olderFetchInFlightRef = useRef(false);
  const computeMaPeriodsRef = useRef(computeMaPeriodsArray);
  computeMaPeriodsRef.current = computeMaPeriodsArray;
  /** 用于判断长均线是否从关→开，仅在「勾选」时补拉带 computeMaPeriods 的请求 */
  const longMaPrevRef = useRef(longMa);
  committedSymbolRef.current = committedSymbol;
  klineIntervalRef.current = klineInterval;
  barsRef.current = bars;
  hasMoreOlderRef.current = hasMoreOlder;
  loadingOlderRef.current = loadingOlder;

  useEffect(() => {
    void (async () => {
      try {
        const list = await fetchSymbolList();
        setSymbols(list);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  useEffect(() => {
    const code = committedSymbol.trim();
    if (!code) {
      setOptionTrades([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const list = await fetchOptionTrades(code);
        if (!cancelled) {
          setOptionTrades(list);
        }
      } catch {
        if (!cancelled) {
          setOptionTrades([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [committedSymbol]);

  /** 任意方式变更后写回 localStorage，与当前股票代码无关 */
  useEffect(() => {
    persistChartIndicators(chartIndicators);
  }, [chartIndicators]);

  /** 其它标签页修改同一键时同步到本页 */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== CHART_INDICATORS_STORAGE_KEY || e.newValue == null) {
        return;
      }
      try {
        const next = normalizeChartIndicators(JSON.parse(e.newValue));
        setChartIndicators(next);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(LONG_MA_STORAGE_KEY, JSON.stringify(longMa));
    } catch {
      /* ignore */
    }
  }, [longMa]);

  /** 焦点不在代码框时，按 A–Z 会聚焦代码框并以该字母<strong>新开</strong>输入（清空原内容，大写） */
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.key.length !== 1 || !/^[a-zA-Z]$/.test(e.key)) {
        return;
      }

      const active = document.activeElement;
      if (active instanceof HTMLElement && active.id === SYMBOL_INPUT_ID) {
        return;
      }
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement
      ) {
        return;
      }
      if (active instanceof HTMLElement && active.isContentEditable) {
        return;
      }

      e.preventDefault();
      const ch = e.key.toUpperCase();
      setSymbolInput(ch);
      window.setTimeout(() => {
        const el = document.getElementById(SYMBOL_INPUT_ID) as HTMLInputElement | null;
        if (!el) {
          return;
        }
        el.focus();
        el.setSelectionRange(1, 1);
      }, 0);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const loadChart = useCallback(
    async (
      code: string,
      interval: KlineInterval,
      options?: { computeMaPeriods?: number[] },
    ) => {
    if (!code.trim()) {
      setBars([]);
      setApiIndicators({});
      setHasMoreOlder(false);
      setPeriodLabel("K 线");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const bundle = await fetchStockChartBundle(code.trim(), {
        interval,
        limit: INITIAL_BAR_LIMIT,
        computeMaPeriods: options?.computeMaPeriods,
      });
      setBars(bundle.bars);
      setApiIndicators(bundle.indicators ?? {});
      setHasMoreOlder(Boolean(bundle.hasMoreOlder));
      const apiToken =
        bundle.interval ?? bundle.resolution ?? bundle.timeframe ?? bundle.barInterval ?? interval;
      setPeriodLabel(resolveKlinePeriodLabel(bundle.bars, apiToken));
    } catch (e) {
      setBars([]);
      setApiIndicators({});
      setHasMoreOlder(false);
      setPeriodLabel("K 线");
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  },
  [],
  );

  /** 仅代码 / 周期变化时拉 K 线；长均线取消勾选不改变依赖，避免多余请求 */
  useEffect(() => {
    void loadChart(committedSymbol, klineInterval, {
      computeMaPeriods: computeMaPeriodsRef.current,
    });
  }, [committedSymbol, klineInterval, loadChart]);

  /** 仅当 MA120/MA200 从关变为开时补拉一次（取库表外的长周期均线） */
  useEffect(() => {
    const prev = longMaPrevRef.current;
    longMaPrevRef.current = longMa;
    if (!committedSymbol.trim()) {
      return;
    }
    const turnedOn =
      (longMa.ma120 && !prev.ma120) || (longMa.ma200 && !prev.ma200);
    if (!turnedOn) {
      return;
    }
    void loadChart(committedSymbol, klineInterval, {
      computeMaPeriods: computeMaPeriodsArray,
    });
  }, [longMa, committedSymbol, klineInterval, loadChart, computeMaPeriodsArray]);

  const commitSymbol = useCallback((raw: string) => {
    const c = raw.trim().toUpperCase();
    setSymbolInput(c);
    setCommittedSymbol(c);
  }, []);

  const loadOlder = useCallback(async () => {
    if (
      olderFetchInFlightRef.current ||
      loadingOlderRef.current ||
      !hasMoreOlderRef.current
    ) {
      return;
    }
    const code = committedSymbolRef.current.trim();
    const curBars = barsRef.current;
    if (!code || curBars.length === 0) {
      return;
    }
    const oldest = curBars[0]!.time;
    olderFetchInFlightRef.current = true;
    setLoadingOlder(true);
    setError(null);
    try {
      const cm = computeMaPeriodsRef.current;
      const bundle = await fetchStockChartBundle(code, {
        interval: klineIntervalRef.current,
        limit: OLDER_CHUNK_LIMIT,
        before: oldest,
        computeMaPeriods: cm.length > 0 ? cm : undefined,
      });
      if (bundle.bars.length === 0) {
        setHasMoreOlder(Boolean(bundle.hasMoreOlder));
        return;
      }
      setBars((prev) => mergeCandlestickBarsAsc(bundle.bars, prev));
      setApiIndicators((prev) => mergeIndicatorMaps(bundle.indicators ?? {}, prev));
      setHasMoreOlder(Boolean(bundle.hasMoreOlder));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      olderFetchInFlightRef.current = false;
      setLoadingOlder(false);
    }
  }, []);

  const chartAreaStyle = useMemo(
    () => ({
      minHeight: "min(72vh, 920px)",
      flex: 1,
      display: "flex" as const,
      flexDirection: "column" as const,
    }),
    [],
  );

  const onIntervalChange = (next: KlineInterval) => {
    setKlineInterval(next);
    persistKlineInterval(next);
  };

  const patchChartIndicator = useCallback(
    (type: ConfigurableIndicatorType, patch: Partial<ChartIndicatorConfig>) => {
      setChartIndicators((prev) =>
        prev.map((c) => (c.type === type ? { ...c, ...patch, type } : c)),
      );
    },
    [],
  );

  const resetChartIndicators = useCallback(() => {
    setChartIndicators([...DEFAULT_CHART_INDICATORS]);
  }, []);

  const indicatorLabel = (t: ConfigurableIndicatorType) => {
    switch (t) {
      case "volume":
        return "成交量";
      case "ma":
        return "MA";
      case "boll":
        return "BOLL";
      default:
        return t;
    }
  };

  return (
    <div className="app">
      <header className="app__header">
        <h1 className="app__title">Splan · {periodLabel}</h1>
        <p className="app__subtitle">
          数据来自 Spring Boot <code>/api/stocks</code>，开发时 Vite 代理到{" "}
          <code>http://localhost:8000</code>
          ；代码请<strong>回车</strong>或从下拉<strong>点选</strong>后再拉 K 线；周期在下方<strong>平铺按钮</strong>切换。
        </p>
        <div className="app__toolbar">
          <label className="app__label" htmlFor="symbol-input">
            代码
          </label>
          <SymbolField
            symbols={symbols}
            value={symbolInput}
            onChange={setSymbolInput}
            onCommit={commitSymbol}
            id="symbol-input"
          />
          <span className="app__label">周期</span>
          <div className="app__interval-pills" role="group" aria-label="K 线周期">
            {KLINE_INTERVAL_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                className={
                  klineInterval === o.value
                    ? "app__interval-pill app__interval-pill--active"
                    : "app__interval-pill"
                }
                onClick={() => onIntervalChange(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="app__btn"
            onClick={() =>
              void loadChart(committedSymbol, klineInterval, {
                computeMaPeriods: computeMaPeriodsArray,
              })
            }
            disabled={loading || !committedSymbol.trim()}
          >
            刷新
          </button>
        </div>
        <div className="app__long-ma-bar" aria-label="长周期均线">
          <span className="app__label">长均线</span>
          <label className="app__long-ma-label">
            <input
              type="checkbox"
              checked={longMa.ma120}
              onChange={(e) =>
                setLongMa((prev) => ({ ...prev, ma120: e.target.checked }))
              }
            />
            MA120
          </label>
          <label className="app__long-ma-label">
            <input
              type="checkbox"
              checked={longMa.ma200}
              onChange={(e) =>
                setLongMa((prev) => ({ ...prev, ma200: e.target.checked }))
              }
            />
            MA200
          </label>
          <span
            className="app__long-ma-hint"
            title="库表无列，勾选后由后端按收盘价计算；日线会向左补足历史。取消勾选不会重新请求。"
          >
            （默认关；勾选时请求后端，取消不请求）
          </span>
        </div>
        <div className="app__indicator-bar" aria-label="图表指标">
          {chartIndicators.map((cfg) => (
            <div key={cfg.type} className="app__indicator-group">
              <label className="app__indicator-label">
                <input
                  type="checkbox"
                  checked={cfg.enabled}
                  onChange={(e) =>
                    patchChartIndicator(cfg.type, { enabled: e.target.checked })
                  }
                />
                {indicatorLabel(cfg.type)}
              </label>
              <select
                className="app__select app__select--compact"
                value={cfg.pane}
                disabled={!cfg.enabled}
                onChange={(e) =>
                  patchChartIndicator(cfg.type, {
                    pane: e.target.value === "sub" ? "sub" : "main",
                  })
                }
                title="主图 / 副图"
              >
                <option value="main">主图</option>
                <option value="sub">副图</option>
              </select>
            </div>
          ))}
          <button
            type="button"
            className="app__btn app__btn--ghost"
            onClick={resetChartIndicators}
          >
            指标默认
          </button>
        </div>
        {error ? <p className="app__error">{error}</p> : null}
      </header>
      <main className="app__main" style={chartAreaStyle}>
        {committedSymbol.trim() ? (
          <div className="app__chart-column">
            <div className="app__chart-wrap">
              {chartOverlayEntries.length > 0 ? (
                <p className="app__chart-option-hint">
                  期权：同色为同一笔；标签前缀「1·」一致即配对。悬停表格行或标注可高亮买卖点与竖线；买卖两日之间显示虚线连接。
                </p>
              ) : null}
              <StockChart
                chartKey={chartKey}
                bars={bars}
                indicators={displayIndicators}
                indicatorConfigs={chartIndicators}
                optionOverlayEntries={chartOverlayEntries.length > 0 ? chartOverlayEntries : undefined}
                highlightedOptionTradeId={highlightedOptionTradeId}
                onOptionOverlayHover={setChartHoverTradeId}
                defaultVisibleBarCount={96}
                loadOlderTriggerBars={14}
                hasMoreOlder={hasMoreOlder}
                loadingOlder={loadingOlder}
                onLoadOlder={loadOlder}
              />
              {loading ? (
                <div className="app__chart-loading-overlay" aria-live="polite">
                  加载中…
                </div>
              ) : null}
            </div>
            <OptionTradePanel
              symbol={committedSymbol}
              highlightedTradeId={highlightedOptionTradeId}
              onRowHover={setTableHoverTradeId}
            />
          </div>
        ) : (
          <div className="app__placeholder">请输入代码并回车或点选以加载 K 线</div>
        )}
      </main>
    </div>
  );
}

export default App;
