"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LogoMark } from "./Logo";
import { useSession } from "@/lib/client/session";
import { useToast } from "@/lib/client/toast";
import { shortAddress } from "@/lib/shared/format";
import { SignInDialog } from "./SignInDialog";

const NAV = [
  { href: "/overview", label: "Overview" },
  { href: "/ecosystem", label: "Ecosystem" },
  { href: "/commitments", label: "Commitments" },
  { href: "/activity", label: "Activity" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const { config, configError, user, loading, signOut, openSignIn } = useSession();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNavOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const isMaintainer = !!user?.memberships.some((m) => m.role === "MAINTAINER");

  return (
    <header className="site-header">
      <a href="#main" className="skip-link">Skip to content</a>
      <div className="container header-inner">
        <Link href="/" className="brand" aria-label="Chain of Consequences home">
          <LogoMark />
          <span className="brand-name">Chain of Consequences</span>
        </Link>
        <button
          className="btn btn-secondary btn-sm menu-toggle" aria-expanded={navOpen} aria-controls="main-nav"
          onClick={() => setNavOpen((o) => !o)}
        >
          Menu
        </button>
        <nav id="main-nav" className={`main-nav ${navOpen ? "open" : ""}`} aria-label="Primary">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={pathname.startsWith(n.href) ? "page" : undefined}>{n.label}</Link>
          ))}
        </nav>
        <div className="header-tools">
          {config?.demoMode ? <Link href="/demo" className="demo-chip" title="Demo Mode: local chain with labelled demo identities">Demo Mode</Link> : null}
          {config?.showcaseMode ? <span className="demo-chip" title="Public showcase: live blockchain and database features are local-only">Public Showcase</span> : null}
          <span className="network-chip" title={config?.showcaseMode ? "Blockchain and database features run locally" : config?.contracts ? `Registry ${config.contracts.registry}` : "Smart contracts pending Sepolia deployment"}>
            <span className={`dot ${configError ? "bad" : config?.contracts ? "ok" : ""}`} aria-hidden="true" />
            {configError ? "Server unavailable" : config ? (config.contracts || config.showcaseMode ? config.networkName : `${config.networkName} · Contracts pending`) : "Connecting…"}
          </span>
          <div className="account" ref={menuRef}>
            {loading ? (
              <span className="btn btn-secondary btn-sm" aria-busy="true">Account</span>
            ) : user ? (
              <button className="btn btn-secondary btn-sm" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
                {user.displayName ?? shortAddress(user.address)}
              </button>
            ) : (
              <button className="btn btn-primary btn-sm" onClick={() => openSignIn()}>Sign in</button>
            )}
            {menuOpen && user ? (
              <div className="account-menu" role="menu">
                <div className="meta">
                  <div className="mono">{user.address}</div>
                  {user.isDemo ? <div>Demo identity on the local chain</div> : <div>Signed in with your wallet</div>}
                  {user.memberships.length ? (
                    <div>{user.memberships.map((m) => `${m.label} ${m.role.toLowerCase()}`).join(", ")}</div>
                  ) : <div>Contributor</div>}
                </div>
                {isMaintainer ? <Link role="menuitem" href="/review">Pending approvals</Link> : null}
                <Link role="menuitem" href="/account">My account</Link>
                {config?.demoMode ? <button role="menuitem" onClick={() => { setMenuOpen(false); openSignIn(); }}>Switch identity</button> : null}
                <Link role="menuitem" href="/team">About the team</Link>
                <Link role="menuitem" href="/privacy">Privacy Policy</Link>
                <Link role="menuitem" href="/terms">Terms &amp; Conditions</Link>
                <button role="menuitem" onClick={async () => { setMenuOpen(false); await signOut(); toast("info", "Signed out."); }}>Sign out</button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <SignInDialog />
    </header>
  );
}
