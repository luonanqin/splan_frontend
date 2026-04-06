import type { InputHTMLAttributes } from "react";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange"
> & {
  /** yyyy-MM-dd，空字符串表示未选（用于可选日期） */
  value: string;
  onChange: (value: string) => void;
};

function tryShowPicker(el: HTMLInputElement) {
  try {
    const extended = el as HTMLInputElement & { showPicker?: () => void };
    extended.showPicker?.();
  } catch {
    /* 无权限或非用户手势时可能抛错，忽略 */
  }
}

/**
 * 浏览器原生日期选择（系统日历），受控 value 为 yyyy-MM-dd。
 * 在获得焦点时调用 showPicker()，尽量一点击输入框即弹出日历（Chrome / Safari 16+ 等支持）。
 */
export function DatePickerInput({ value, onChange, className, onFocus, ...rest }: Props) {
  return (
    <input
      {...rest}
      type="date"
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onFocus={(e) => {
        tryShowPicker(e.currentTarget);
        onFocus?.(e);
      }}
    />
  );
}
