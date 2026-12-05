"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, announceChange, setCsrfToken } from "./api";
import { connectWallet, ensureChain, signMessage } from "./wallet";

export type PublicConfig = {
  chainId: number;
  networkName: string;
  isLocalChain: boolean;
  demoMode: boolean;
  showcaseMode?: boolean;
  explorerUrl: string | null;
  rpcUrlForWallet: string | null;
  contracts: { registry: string; token: string; deployBlock: number; eventAdapter: string } | null;
};
export type SessionUser = {
  id: string;
  address: `0x${string}`;
  displayName: string | null;
  isAdmin: boolean;
  isDemo: boolean;
  memberships: { projectId: string; slug: string; label: string; role: "OWNER" | "MAINTAINER" }[];
};

type Ctx = {
  config: PublicConfig | null;
  configError: string | null;
  user: SessionUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signInWithWallet: () => Promise<void>;
  signInDemo: (persona: string) => Promise<void>;
  signOut: () => Promise<void>;
  hasRole: (slug: string, role: "OWNER" | "MAINTAINER") => boolean;
  signInOpen: boolean;
  openSignIn: (open?: boolean) => void;
};

const SessionContext = createContext<Ctx | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [signInOpen, setSignInOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const s = await api<{ user: SessionUser | null; csrfToken: string | null }>("/api/auth/session");
      setUser(s.user);
      setCsrfToken(s.csrfToken);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    api<PublicConfig>("/api/config").then(setConfig).catch((e) => setConfigError(e.message));
    refresh();
  }, [refresh]);

  const signInWithWallet = useCallback(async () => {
    if (!config) throw new Error("Configuration not loaded yet.");
    const address = await connectWallet();
    await ensureChain(config);
    const { message } = await api<{ message: string }>("/api/auth/nonce", { body: { address } });
    const signature = await signMessage(address, message);
    await api("/api/auth/verify", { body: { message, signature } });
    await refresh();
    announceChange();
  }, [config, refresh]);

  const signInDemo = useCallback(async (persona: string) => {
    await api("/api/demo/login", { body: { persona } });
    await refresh();
    announceChange();
  }, [refresh]);

  const signOut = useCallback(async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    setCsrfToken(null);
    setUser(null);
    announceChange();
  }, []);

  const value = useMemo<Ctx>(() => ({
    config, configError, user, loading, refresh, signInWithWallet, signInDemo, signOut,
    hasRole: (slug, role) => !!user?.memberships.some((m) => m.slug === slug && m.role === role),
    signInOpen, openSignIn: (o = true) => setSignInOpen(o),
  }), [config, configError, user, loading, refresh, signInWithWallet, signInDemo, signOut, signInOpen]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Ctx {
  const c = useContext(SessionContext);
  if (!c) throw new Error("useSession must be used inside SessionProvider");
  return c;
}
