import { apiDelete, apiGet, apiPost, apiPut } from "@/api/client";
import type { OptionTradeRecord, OptionTradeWriteRequest } from "@/types/optionTrade";

function encPathSymbol(symbol: string): string {
  return encodeURIComponent(symbol.trim().toUpperCase());
}

export async function fetchOptionTrades(symbol: string): Promise<OptionTradeRecord[]> {
  const path = `/api/stocks/${encPathSymbol(symbol)}/option-trades`;
  return apiGet<OptionTradeRecord[]>(path);
}

export async function createOptionTrade(
  symbol: string,
  body: OptionTradeWriteRequest,
): Promise<OptionTradeRecord> {
  const path = `/api/stocks/${encPathSymbol(symbol)}/option-trades`;
  return apiPost<OptionTradeRecord>(path, body);
}

export async function updateOptionTrade(
  symbol: string,
  id: number,
  body: OptionTradeWriteRequest,
): Promise<OptionTradeRecord> {
  const path = `/api/stocks/${encPathSymbol(symbol)}/option-trades/${id}`;
  return apiPut<OptionTradeRecord>(path, body);
}

export async function deleteOptionTrade(symbol: string, id: number): Promise<void> {
  const path = `/api/stocks/${encPathSymbol(symbol)}/option-trades/${id}`;
  return apiDelete(path);
}
