export const OPTION_PAIR_COLORS = [
  "#26a69a",
  "#42a5f5",
  "#ab47bc",
  "#ff7043",
  "#ffca28",
  "#66bb6a",
  "#26c6da",
  "#ec407a",
  "#8d6e63",
  "#5c6bc0",
  "#7cb342",
  "#ffa726",
];

export function optionPairMarkerColor(tradeId: number): string {
  const idx = Math.abs(tradeId) % OPTION_PAIR_COLORS.length;
  return OPTION_PAIR_COLORS[idx]!;
}
