"use client";
import Link from "next/link";
import { useSession } from "@/lib/client/session";

export function ShowcaseNotice({ compact = false }: { compact?: boolean }) {
  const { config } = useSession();
  if (!config?.showcaseMode) return null;

  return (
    <div className="alert alert-info" role="status" style={{ marginBottom: compact ? "1rem" : "1.25rem" }}>
      <p style={{ margin: 0 }}>
        <strong>Public Showcase · Local-only blockchain features:</strong> Smart-contract transactions, PostgreSQL indexing,
        and privileged demo login/faucet/reset run on the local Hardhat stack only and are disabled here.{" "}
        <Link href="/#chocolate-chain" style={{ textDecoration: "underline" }}>
          Play the Chocolate Chain mini-game
        </Link>{" "}
        to experience the protocol live in your browser.
      </p>
    </div>
  );
}
