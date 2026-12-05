"use client";
import { useEffect, type ReactNode } from "react";
import { SessionProvider } from "@/lib/client/session";
import { ToastProvider } from "@/lib/client/toast";

export function Providers({ children }: { children: ReactNode }) {
  // Marks the document as interactive once React has hydrated (used by the e2e tests).
  useEffect(() => { document.documentElement.dataset.hydrated = "true"; }, []);
  return (
    <ToastProvider>
      <SessionProvider>{children}</SessionProvider>
    </ToastProvider>
  );
}
