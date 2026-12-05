import { formatUnits } from "viem";
import { TOKEN_DECIMALS, TOKEN_SYMBOL } from "./domain";

export function formatTokens(baseUnits: string | bigint | null | undefined, withSymbol = true): string {
  if (baseUnits === null || baseUnits === undefined || baseUnits === "") return "0";
  const value = formatUnits(BigInt(baseUnits), TOKEN_DECIMALS);
  const [whole, frac = ""] = value.split(".");
  const wholeFmt = Number(whole).toLocaleString("en-GB");
  const trimmed = frac.slice(0, 4).replace(/0+$/, "");
  const out = trimmed ? `${wholeFmt}.${trimmed}` : wholeFmt;
  return withSymbol ? `${out} ${TOKEN_SYMBOL}` : out;
}

export function formatEth(wei: string | bigint): string {
  const v = formatUnits(BigInt(wei), 18);
  const [w, f = ""] = v.split(".");
  const t = f.slice(0, 4).replace(/0+$/, "");
  return `${Number(w).toLocaleString("en-GB")}${t ? `.${t}` : ""} ETH`;
}

export function shortAddress(addr: string | null | undefined): string {
  if (!addr) return "";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function shortHash(hash: string | null | undefined): string {
  if (!hash) return "";
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

export function formatDateTime(d: string | Date | null | undefined): string {
  if (!d) return "";
  return new Date(d).toLocaleString("en-GB", {
    day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function formatDate(d: string | Date | null | undefined): string {
  if (!d) return "";
  return new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

export function relativeTime(d: string | Date, now = Date.now()): string {
  const diff = new Date(d).getTime() - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000], ["second", 1000],
  ];
  for (const [unit, ms] of units) {
    if (abs >= ms || unit === "second") return rtf.format(Math.round(diff / ms), unit);
  }
  return "";
}

export function commitmentRef(onchainId: number | null | undefined): string {
  return onchainId ? `#${onchainId}` : "Pending";
}
