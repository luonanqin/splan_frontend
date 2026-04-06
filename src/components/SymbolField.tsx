import { useCallback, useMemo, useRef, useState } from "react";
import "./SymbolField.css";

export interface SymbolFieldProps {
  symbols: string[];
  value: string;
  onChange: (v: string) => void;
  /** 回车或从列表点选时调用；输入框内字母已实时转大写 */
  onCommit: (raw: string) => void;
  maxSuggestions?: number;
  id?: string;
  placeholder?: string;
}

/**
 * 前缀匹配建议（最多 {@link maxSuggestions} 条），输入过程不触发父级请求；
 * 仅回车或鼠标点选一条建议时 {@link onCommit}。
 */
export function SymbolField({
  symbols,
  value,
  onChange,
  onCommit,
  maxSuggestions = 50,
  id = "symbol-input",
  placeholder = "输入代码，回车或点选加载",
}: SymbolFieldProps) {
  const [open, setOpen] = useState(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prefix = value.trim().toUpperCase();
  const suggestions = useMemo(() => {
    if (!prefix) {
      return [];
    }
    const out: string[] = [];
    for (const s of symbols) {
      if (s.toUpperCase().startsWith(prefix)) {
        out.push(s);
        if (out.length >= maxSuggestions) {
          break;
        }
      }
    }
    return out;
  }, [symbols, prefix, maxSuggestions]);

  const clearBlurTimer = useCallback(() => {
    if (blurTimer.current) {
      clearTimeout(blurTimer.current);
      blurTimer.current = null;
    }
  }, []);

  const handleFocus = useCallback(() => {
    clearBlurTimer();
    setOpen(true);
  }, [clearBlurTimer]);

  const handleBlur = useCallback(() => {
    blurTimer.current = setTimeout(() => setOpen(false), 180);
  }, []);

  const pickSuggestion = useCallback(
    (code: string) => {
      clearBlurTimer();
      onCommit(code);
      setOpen(false);
    },
    [onCommit, clearBlurTimer],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      clearBlurTimer();
      onCommit(value);
      setOpen(false);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showList = open && prefix.length > 0 && suggestions.length > 0;

  return (
    <div className="symbol-field">
      <input
        id={id}
        className="app__input symbol-field__input"
        type="text"
        value={value}
        onChange={(e) => {
          const v = e.target.value.toUpperCase();
          onChange(v);
          // 回车/点选后会 setOpen(false)，但焦点仍在输入框，不会再次触发 onFocus，需随输入重新打开
          if (v.trim()) {
            setOpen(true);
          }
        }}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={showList ? `${id}-listbox` : undefined}
      />
      {showList ? (
        <ul
          id={`${id}-listbox`}
          className="symbol-field__list"
          role="listbox"
        >
          {suggestions.map((s) => (
            <li
              key={s}
              role="option"
              className="symbol-field__item"
              onMouseDown={(e) => {
                e.preventDefault();
                pickSuggestion(s);
              }}
            >
              {s}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
