"use client";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/client/session";
import { useToast } from "@/lib/client/toast";
import { api } from "@/lib/client/api";
import { shortAddress } from "@/lib/shared/format";
import { getProvider } from "@/lib/client/wallet";
import { Spinner } from "./ui";

type Persona = { key: string; name: string; title: string; address: string; roles: string[] };

export function SignInDialog() {
  const { config, signInOpen, openSignIn, signInWithWallet, signInDemo, user } = useSession();
  const toast = useToast();
  const ref = useRef<HTMLDialogElement>(null);
  const [personas, setPersonas] = useState<Persona[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasWallet, setHasWallet] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (signInOpen && !d.open) {
      d.showModal();
      setError(null);
      setHasWallet(!!getProvider());
    } else if (!signInOpen && d.open) d.close();
  }, [signInOpen]);

  useEffect(() => {
    if (signInOpen && config?.demoMode && !personas) {
      api<{ personas: Persona[] }>("/api/demo/personas").then((r) => setPersonas(r.personas)).catch(() => setPersonas([]));
    }
  }, [signInOpen, config?.demoMode, personas]);

  async function run(key: string, fn: () => Promise<void>, success: string) {
    setBusy(key);
    setError(null);
    try {
      await fn();
      toast("success", success);
      openSignIn(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <dialog ref={ref} className="modal" aria-labelledby="signin-title" onClose={() => openSignIn(false)}>
      <div className="modal-head">
        <h2 id="signin-title">Sign in</h2>
        <button className="btn btn-ghost btn-sm" onClick={() => openSignIn(false)} aria-label="Close">Close</button>
      </div>
      <div className="modal-body stack">
        {error ? <div className="alert alert-error" role="alert">{error}</div> : null}
        {config?.showcaseMode ? (
          <div className="alert alert-info">
            <p style={{ margin: 0 }}>
              <strong>Local-only authentication:</strong> Wallet sign-in, demo personas, faucet, and reset require the local Hardhat chain and PostgreSQL backend and are disabled in this public showcase.
            </p>
          </div>
        ) : (
          <section>
            <h3 style={{ fontSize: "1.05rem" }}>MetaMask / Browser wallet</h3>
            <p className="small muted">
              Sign a standard Sign-In with Ethereum (SIWE) message. First-time wallets are registered automatically in PostgreSQL; signing proves you control the address and costs zero gas.
            </p>
            <button className="btn btn-primary" disabled={!!busy} onClick={() => run("wallet", signInWithWallet, "Signed in with your wallet.")}>
              {busy === "wallet" ? <Spinner /> : null} {hasWallet ? "Connect wallet and sign" : "Connect wallet"}
            </button>
            {!hasWallet ? (
              <p className="small muted" style={{ marginTop: "0.5rem" }}>
                No wallet extension detected in this browser window. Install MetaMask (or enable the MetaMask extension for Incognito windows) to sign in.
              </p>
            ) : null}
          </section>
        )}
        {config?.demoMode ? (
          <section>
            <hr className="divider" />
            <h3 style={{ fontSize: "1.05rem" }}>Demo identities <span className="tag tag-sim">Local chain only</span></h3>
            <p className="small muted">
              Fictional people for the hackathon demonstration. Their keys are disposable local development keys held by
              this local server. They do not exist on any public network.
            </p>
            {personas === null ? <p className="small">Loading identities…</p> : (
              <div className="persona-list">
                {personas.map((p) => (
                  <button key={p.key} className="persona" disabled={!!busy} aria-current={user?.address === p.address ? "true" : undefined}
                    onClick={() => run(p.key, () => signInDemo(p.key), `Signed in as ${p.name} (demo).`)}>
                    <span>
                      <strong>{p.name}</strong>
                      <small>{p.title}{p.roles.length ? ` · ${p.roles.join(", ")}` : ""}</small>
                    </span>
                    <span className="mono small">{busy === p.key ? <Spinner /> : shortAddress(p.address)}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        ) : null}
      </div>
    </dialog>
  );
}
