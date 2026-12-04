"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="panel narrow">
      <h1>Couldn’t load this page</h1>
      <p>Check your connection and try again.</p>
      <button className="primary" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
