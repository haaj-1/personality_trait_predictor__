/** "0.39" style: two decimals, no leading zero ("±.39" reads oddly to most people). */
export function fmt2(x: number): string {
  return x.toFixed(2);
}

/** 0.861 -> "0.86" for correlation / R² style numbers: always two decimals with a leading
 * zero, so ".99" and "1.00" never sit side by side with different alignment. */
export function fmtCoef(x: number): string {
  return x.toFixed(2);
}

export function fmtPct(share: number, digits = 0): string {
  return `${(share * 100).toFixed(digits)}%`;
}

export function fmtInt(n: number): string {
  return n.toLocaleString("en-US");
}

export function signed(x: number, digits = 2): string {
  const s = Math.abs(x).toFixed(digits);
  return x >= 0 ? `+${s}` : `−${s}`;
}
