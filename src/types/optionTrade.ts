/** 与后端 OptionTradeRecordDto 一致 */
export type OptionTradeRecord = {
  id: number;
  underlyingCode: string;
  strikePrice: number;
  optionRight: "call" | "put";
  expirationDate: string;
  buyDate: string;
  sellDate: string | null;
  buyPrice: number;
  sellPrice: number | null;
  quantity: number;
};

/** 新增 / 更新请求体（与 OptionTradeRecordWriteRequest 一致） */
export type OptionTradeWriteRequest = {
  strikePrice: number;
  optionRight: "call" | "put";
  expirationDate: string;
  buyDate: string;
  sellDate: string | null;
  buyPrice: number;
  sellPrice: number | null;
  quantity: number;
};
