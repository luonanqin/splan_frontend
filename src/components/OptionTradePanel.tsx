import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  createOptionTrade,
  deleteOptionTrade,
  fetchOptionTrades,
  updateOptionTrade,
} from "@/api/optionTradeApi";
import type { OptionTradeRecord, OptionTradeWriteRequest } from "@/types/optionTrade";
import { DatePickerInput } from "@/components/DatePickerInput";
import "./OptionTradePanel.css";

type Draft = {
  strikePrice: string;
  optionRight: "call" | "put";
  expirationDate: string;
  buyDate: string;
  sellDate: string;
  buyPrice: string;
  sellPrice: string;
  quantity: string;
};

/** 本地日历日 yyyy-MM-dd（用于 date 控件默认值） */
function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function emptyDraft(): Draft {
  const t = todayISO();
  return {
    strikePrice: "",
    optionRight: "call",
    expirationDate: "",
    buyDate: t,
    sellDate: "",
    buyPrice: "",
    sellPrice: "",
    quantity: "1",
  };
}

function rowToDraft(r: OptionTradeRecord): Draft {
  return {
    strikePrice: String(r.strikePrice),
    optionRight: r.optionRight === "put" ? "put" : "call",
    expirationDate: r.expirationDate,
    buyDate: r.buyDate,
    sellDate: r.sellDate ?? "",
    buyPrice: String(r.buyPrice),
    sellPrice: r.sellPrice != null ? String(r.sellPrice) : "",
    quantity: String(r.quantity),
  };
}

function parseDraft(d: Draft): OptionTradeWriteRequest {
  const strike = Number(d.strikePrice);
  const buyPx = Number(d.buyPrice);
  const sellPxStr = d.sellPrice.trim();
  const sellPx =
    sellPxStr === "" ? null : Number(sellPxStr);
  const qty = parseInt(d.quantity, 10);
  if (!Number.isFinite(strike) || !Number.isFinite(buyPx)) {
    throw new Error("行权价、买入价须为有效数字");
  }
  if (!Number.isFinite(qty) || qty < 1) {
    throw new Error("数量须为正整数");
  }
  if (sellPx !== null && !Number.isFinite(sellPx)) {
    throw new Error("卖出价须为有效数字或留空");
  }
  if (!d.expirationDate.trim()) {
    throw new Error("请选择到期日");
  }
  if (!d.buyDate.trim()) {
    throw new Error("请选择买入日");
  }
  return {
    strikePrice: strike,
    optionRight: d.optionRight,
    expirationDate: d.expirationDate.trim(),
    buyDate: d.buyDate.trim(),
    sellDate: d.sellDate.trim() === "" ? null : d.sellDate.trim(),
    buyPrice: buyPx,
    sellPrice: sellPx,
    quantity: qty,
  };
}

type Props = {
  symbol: string;
  /** 与 K 线标注联动高亮 */
  highlightedTradeId?: number | null;
  onRowHover?: (tradeId: number | null) => void;
};

const DELETE_POPOVER_W = 280;
const DELETE_POPOVER_MARGIN = 8;

type DeletePopoverPos = { id: number; top: number; left: number };

function computeDeletePopoverPos(anchor: DOMRect): { top: number; left: number } {
  let left = anchor.left;
  let top = anchor.bottom + DELETE_POPOVER_MARGIN;
  if (left + DELETE_POPOVER_W > window.innerWidth - DELETE_POPOVER_MARGIN) {
    left = window.innerWidth - DELETE_POPOVER_MARGIN - DELETE_POPOVER_W;
  }
  if (left < DELETE_POPOVER_MARGIN) {
    left = DELETE_POPOVER_MARGIN;
  }
  const estH = 118;
  if (top + estH > window.innerHeight - DELETE_POPOVER_MARGIN) {
    top = anchor.top - DELETE_POPOVER_MARGIN - estH;
  }
  if (top < DELETE_POPOVER_MARGIN) {
    top = DELETE_POPOVER_MARGIN;
  }
  return { top, left };
}

export function OptionTradePanel({
  symbol,
  highlightedTradeId = null,
  onRowHover,
}: Props) {
  const [rows, setRows] = useState<OptionTradeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDraft, setModalDraft] = useState<Draft>(() => emptyDraft());
  /** 每次打开「新增」递增，保证日期控件重新挂载，默认「今天」生效 */
  const [modalSession, setModalSession] = useState(0);
  const [modalSaving, setModalSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  /** 表格外浮层：锚定在删除按钮旁 */
  const [deletePopover, setDeletePopover] = useState<DeletePopoverPos | null>(null);
  const deletePopoverRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const code = symbol.trim();
    if (!code) {
      setRows([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await fetchOptionTrades(code);
      setRows(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [symbol]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!deletePopover) {
      return;
    }
    const onScrollOrResize = () => setDeletePopover(null);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [deletePopover]);

  useEffect(() => {
    if (!deletePopover) {
      return;
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) {
        return;
      }
      if (deletePopoverRef.current?.contains(t)) {
        return;
      }
      if (t.closest("[data-opt-delete-anchor]")) {
        return;
      }
      setDeletePopover(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [deletePopover]);

  useEffect(() => {
    if (!deletePopover) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDeletePopover(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [deletePopover]);

  const startEdit = (r: OptionTradeRecord) => {
    setDeletePopover(null);
    setEditingId(r.id);
    setDraft(rowToDraft(r));
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft(null);
  };

  const saveEdit = async () => {
    if (editingId == null || draft == null) {
      return;
    }
    let body: OptionTradeWriteRequest;
    try {
      body = parseDraft(draft);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    setSavingId(editingId);
    setError(null);
    try {
      await updateOptionTrade(symbol, editingId, body);
      setEditingId(null);
      setDraft(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSavingId(null);
    }
  };

  const openModal = () => {
    setDeletePopover(null);
    setModalDraft(emptyDraft());
    setModalSession((s) => s + 1);
    setModalOpen(true);
    setError(null);
  };

  const closeModal = () => {
    if (modalSaving) {
      return;
    }
    setModalOpen(false);
  };

  const openDeletePopover = (e: React.MouseEvent<HTMLButtonElement>, id: number) => {
    const r = e.currentTarget.getBoundingClientRect();
    setDeletePopover((prev) => {
      if (prev?.id === id) {
        return null;
      }
      const { top, left } = computeDeletePopoverPos(r);
      return { id, top, left };
    });
    setError(null);
  };

  const executeDelete = async (id: number) => {
    setDeletePopover(null);
    setDeletingId(id);
    setError(null);
    try {
      await deleteOptionTrade(symbol, id);
      if (editingId === id) {
        setEditingId(null);
        setDraft(null);
      }
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeletingId(null);
    }
  };

  const saveModal = async () => {
    let body: OptionTradeWriteRequest;
    try {
      body = parseDraft(modalDraft);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    setModalSaving(true);
    setError(null);
    try {
      await createOptionTrade(symbol, body);
      setModalOpen(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setModalSaving(false);
    }
  };

  const fmtNum = (n: number | null | undefined) => {
    if (n == null || Number.isNaN(n)) {
      return "—";
    }
    return Number(n).toFixed(2);
  };

  const fmtDate = (s: string | null | undefined) => {
    if (s == null || s === "") {
      return "—";
    }
    return s;
  };

  return (
    <section className="opt-panel" aria-label="期权交易">
      <div className="opt-panel__head">
        <h2 className="opt-panel__title">期权交易</h2>
        <div className="opt-panel__actions">
          <button type="button" className="opt-panel__btn" onClick={() => void load()} disabled={loading}>
            刷新
          </button>
          <button type="button" className="opt-panel__btn opt-panel__btn--primary" onClick={openModal}>
            新增
          </button>
        </div>
      </div>
      {error ? <p className="opt-panel__error">{error}</p> : null}
      {loading && rows.length === 0 ? (
        <p className="opt-panel__hint">加载中…</p>
      ) : rows.length === 0 ? (
        <p className="opt-panel__hint">暂无记录，可点击「新增」添加。</p>
      ) : (
        <div className="opt-panel__table-wrap">
          <table className="opt-panel__table">
            <thead>
              <tr>
                <th>行权价</th>
                <th>方向</th>
                <th>到期日</th>
                <th>买入日</th>
                <th>卖出日</th>
                <th>买入价</th>
                <th>卖出价</th>
                <th>数量</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isEdit = editingId === r.id && draft != null;
                return (
                  <tr
                    key={r.id}
                    className={
                      highlightedTradeId === r.id ? "opt-panel__tr opt-panel__tr--hl" : undefined
                    }
                    onMouseEnter={() => onRowHover?.(r.id)}
                    onMouseLeave={() => onRowHover?.(null)}
                  >
                    <td>
                      {isEdit ? (
                        <input
                          className="opt-panel__input opt-panel__input--table"
                          value={draft.strikePrice}
                          onChange={(e) =>
                            setDraft((d) => (d ? { ...d, strikePrice: e.target.value } : d))
                          }
                        />
                      ) : (
                        fmtNum(r.strikePrice)
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <select
                          className="opt-panel__select opt-panel__select--table"
                          value={draft.optionRight}
                          onChange={(e) =>
                            setDraft((d) =>
                              d
                                ? {
                                    ...d,
                                    optionRight: e.target.value === "put" ? "put" : "call",
                                  }
                                : d,
                            )
                          }
                        >
                          <option value="call">call</option>
                          <option value="put">put</option>
                        </select>
                      ) : (
                        r.optionRight
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <input
                          className="opt-panel__input opt-panel__input--table opt-panel__input--date"
                          type="date"
                          value={draft.expirationDate}
                          onChange={(e) =>
                            setDraft((d) => (d ? { ...d, expirationDate: e.target.value } : d))
                          }
                        />
                      ) : (
                        fmtDate(r.expirationDate)
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <input
                          className="opt-panel__input opt-panel__input--table opt-panel__input--date"
                          type="date"
                          value={draft.buyDate}
                          onChange={(e) =>
                            setDraft((d) => (d ? { ...d, buyDate: e.target.value } : d))
                          }
                        />
                      ) : (
                        fmtDate(r.buyDate)
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <input
                          className="opt-panel__input opt-panel__input--table opt-panel__input--date"
                          type="date"
                          value={draft.sellDate}
                          onChange={(e) =>
                            setDraft((d) => (d ? { ...d, sellDate: e.target.value } : d))
                          }
                        />
                      ) : (
                        fmtDate(r.sellDate)
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <input
                          className="opt-panel__input opt-panel__input--table"
                          value={draft.buyPrice}
                          onChange={(e) =>
                            setDraft((d) => (d ? { ...d, buyPrice: e.target.value } : d))
                          }
                        />
                      ) : (
                        fmtNum(r.buyPrice)
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <input
                          className="opt-panel__input opt-panel__input--table"
                          value={draft.sellPrice}
                          onChange={(e) =>
                            setDraft((d) => (d ? { ...d, sellPrice: e.target.value } : d))
                          }
                          placeholder="未平仓可空"
                        />
                      ) : (
                        fmtNum(r.sellPrice)
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <input
                          className="opt-panel__input opt-panel__input--table opt-panel__input--qty"
                          value={draft.quantity}
                          onChange={(e) =>
                            setDraft((d) => (d ? { ...d, quantity: e.target.value } : d))
                          }
                        />
                      ) : (
                        r.quantity
                      )}
                    </td>
                    <td>
                      {isEdit ? (
                        <span className="opt-panel__row-actions">
                          <button
                            type="button"
                            className="opt-panel__link"
                            onClick={() => void saveEdit()}
                            disabled={savingId === r.id}
                          >
                            {savingId === r.id ? "保存中…" : "保存"}
                          </button>
                          <button
                            type="button"
                            className="opt-panel__link"
                            onClick={cancelEdit}
                            disabled={savingId === r.id}
                          >
                            取消
                          </button>
                        </span>
                      ) : (
                        <span className="opt-panel__row-actions">
                          <button type="button" className="opt-panel__link" onClick={() => startEdit(r)}>
                            编辑
                          </button>
                          <button
                            type="button"
                            className="opt-panel__link opt-panel__link--danger"
                            data-opt-delete-anchor
                            onClick={(e) => openDeletePopover(e, r.id)}
                            disabled={deletingId === r.id}
                          >
                            删除
                          </button>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen ? (
        <div className="opt-modal" role="dialog" aria-modal="true" aria-labelledby="opt-modal-title">
          <button type="button" className="opt-modal__backdrop" aria-label="关闭" onClick={closeModal} />
          <div className="opt-modal__card" key={modalSession}>
            <h3 id="opt-modal-title" className="opt-modal__title">
              新增期权交易
            </h3>
            <p className="opt-modal__date-hint">
              点击日期框会尝试直接打开系统日历；<strong>买入日</strong>默认今天，<strong>到期日</strong>请自行选择。
            </p>
            <div className="opt-modal__grid">
              <label className="opt-modal__field">
                行权价
                <input
                  className="opt-modal__control"
                  value={modalDraft.strikePrice}
                  onChange={(e) => setModalDraft((d) => ({ ...d, strikePrice: e.target.value }))}
                />
              </label>
              <label className="opt-modal__field">
                方向
                <select
                  className="opt-modal__control opt-modal__control--select"
                  value={modalDraft.optionRight}
                  onChange={(e) =>
                    setModalDraft((d) => ({
                      ...d,
                      optionRight: e.target.value === "put" ? "put" : "call",
                    }))
                  }
                >
                  <option value="call">call</option>
                  <option value="put">put</option>
                </select>
              </label>
              <label className="opt-modal__field">
                到期日
                <DatePickerInput
                  className="opt-modal__control opt-modal__control--date"
                  value={modalDraft.expirationDate}
                  onChange={(v) => setModalDraft((d) => ({ ...d, expirationDate: v }))}
                  aria-label="到期日"
                />
              </label>
              <label className="opt-modal__field">
                买入日
                <DatePickerInput
                  className="opt-modal__control opt-modal__control--date"
                  value={modalDraft.buyDate}
                  onChange={(v) => setModalDraft((d) => ({ ...d, buyDate: v }))}
                  aria-label="买入日"
                />
              </label>
              <label className="opt-modal__field">
                卖出日（可选）
                <DatePickerInput
                  className="opt-modal__control opt-modal__control--date"
                  value={modalDraft.sellDate}
                  onChange={(v) => setModalDraft((d) => ({ ...d, sellDate: v }))}
                  aria-label="卖出日，未平仓可留空"
                />
              </label>
              <label className="opt-modal__field">
                买入价
                <input
                  className="opt-modal__control"
                  value={modalDraft.buyPrice}
                  onChange={(e) => setModalDraft((d) => ({ ...d, buyPrice: e.target.value }))}
                />
              </label>
              <label className="opt-modal__field">
                卖出价
                <input
                  className="opt-modal__control"
                  value={modalDraft.sellPrice}
                  onChange={(e) => setModalDraft((d) => ({ ...d, sellPrice: e.target.value }))}
                  placeholder="可选"
                />
              </label>
              <label className="opt-modal__field">
                数量
                <input
                  className="opt-modal__control"
                  value={modalDraft.quantity}
                  onChange={(e) => setModalDraft((d) => ({ ...d, quantity: e.target.value }))}
                />
              </label>
            </div>
            <div className="opt-modal__footer">
              <button
                type="button"
                className="opt-panel__btn"
                onClick={closeModal}
                disabled={modalSaving}
              >
                取消
              </button>
              <button
                type="button"
                className="opt-panel__btn opt-panel__btn--primary"
                onClick={() => void saveModal()}
                disabled={modalSaving}
              >
                {modalSaving ? "保存中…" : "保存"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {deletePopover
        ? createPortal(
            <div
              ref={deletePopoverRef}
              className="opt-delete-popover"
              style={{
                top: deletePopover.top,
                left: deletePopover.left,
                width: DELETE_POPOVER_W,
              }}
              role="dialog"
              aria-modal="true"
              aria-labelledby="opt-delete-popover-title"
            >
              <p id="opt-delete-popover-title" className="opt-delete-popover__title">
                确定删除这条记录？
              </p>
              <p className="opt-delete-popover__hint">删除后不可恢复。</p>
              <div className="opt-delete-popover__actions">
                <button
                  type="button"
                  className="opt-panel__btn opt-delete-popover__btn-cancel"
                  onClick={() => setDeletePopover(null)}
                  disabled={deletingId === deletePopover.id}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="opt-panel__btn opt-delete-popover__btn-ok"
                  onClick={() => void executeDelete(deletePopover.id)}
                  disabled={deletingId === deletePopover.id}
                >
                  {deletingId === deletePopover.id ? "删除中…" : "确定删除"}
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </section>
  );
}
