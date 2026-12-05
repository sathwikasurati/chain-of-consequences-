"use client";
// Minimal EIP-1193 integration: no wallet SDKs, no third-party scripts.

type Eip1193 = { request: (a: { method: string; params?: unknown[] }) => Promise<unknown> };

export function getProvider(): Eip1193 | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { ethereum?: Eip1193 }).ethereum) ?? null;
}

export class WalletError extends Error {}

function explain(e: unknown): WalletError {
  const err = e as { code?: number; message?: string };
  if (err?.code === 4001) return new WalletError("The request was rejected in your wallet.");
  if (err?.code === -32002) return new WalletError("Your wallet already has a pending request. Open the wallet to continue.");
  return new WalletError(err?.message?.split("\n")[0]?.slice(0, 200) ?? "The wallet request failed.");
}

export async function connectWallet(): Promise<`0x${string}`> {
  const p = getProvider();
  if (!p) throw new WalletError("No browser wallet found. Install a wallet extension, or use a demo identity in Demo Mode.");
  try {
    const accounts = (await p.request({ method: "eth_requestAccounts" })) as string[];
    if (!accounts?.[0]) throw new WalletError("No account was shared by the wallet.");
    return accounts[0] as `0x${string}`;
  } catch (e) {
    throw e instanceof WalletError ? e : explain(e);
  }
}

export async function ensureChain(cfg: { chainId: number; networkName: string; rpcUrlForWallet: string | null }) {
  const p = getProvider();
  if (!p) throw new WalletError("No browser wallet found.");
  const hex = `0x${cfg.chainId.toString(16)}`;
  const current = (await p.request({ method: "eth_chainId" })) as string;
  if (parseInt(current, 16) === cfg.chainId) return;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
  } catch (e) {
    const code = (e as { code?: number }).code;
    if (code === 4902 && cfg.rpcUrlForWallet) {
      try {
        await p.request({
          method: "wallet_addEthereumChain",
          params: [{ chainId: hex, chainName: cfg.networkName, rpcUrls: [cfg.rpcUrlForWallet], nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 } }],
        });
        return;
      } catch (e2) {
        throw explain(e2);
      }
    }
    throw new WalletError(`Switch your wallet to ${cfg.networkName} and try again.`);
  }
}

export async function signMessage(address: string, message: string): Promise<`0x${string}`> {
  const p = getProvider();
  if (!p) throw new WalletError("No browser wallet found.");
  try {
    return (await p.request({ method: "personal_sign", params: [message, address] })) as `0x${string}`;
  } catch (e) {
    throw explain(e);
  }
}

export async function sendTransaction(from: string, req: { to: string; data: string }): Promise<`0x${string}`> {
  const p = getProvider();
  if (!p) throw new WalletError("No browser wallet found.");
  try {
    return (await p.request({ method: "eth_sendTransaction", params: [{ from, to: req.to, data: req.data }] })) as `0x${string}`;
  } catch (e) {
    throw explain(e);
  }
}
