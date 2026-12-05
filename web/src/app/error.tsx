"use client";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="container page">
      <h1>Something went wrong</h1>
      <p className="lede">This page could not be displayed. No transaction was sent because of this error.</p>
      <button className="btn btn-primary" onClick={reset}>Try again</button>
    </div>
  );
}
