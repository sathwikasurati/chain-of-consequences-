"use client";
import { useSession } from "@/lib/client/session";

export function SignInPrompt() {
  const { openSignIn } = useSession();
  return (
    <div className="alert alert-info">
      <div>
        <p>Sign in as a project maintainer to see submissions waiting for your review.</p>
        <button className="btn btn-primary btn-sm" onClick={() => openSignIn()}>Sign in</button>
      </div>
    </div>
  );
}
