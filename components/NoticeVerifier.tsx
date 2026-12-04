"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

type Verification = {
  mode?: string;
  summary: string;
  claims: {
    original: string; label: string; reason: string; question: string | null;
    evidence: { notice_id: string; excerpt: string; issue_date: string }[];
  }[];
};

export function NoticeVerifier() {
  const [result, setResult] = useState<Verification | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setResult(null);
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fields)),
      });
      if (response.redirected) throw new Error("Sign in again to check announcements.");
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Could not check announcements.");
      setResult(payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="panel notice-verifier">
    <form className="stack" onSubmit={check}>
      <label>Check a forward against official announcements
        <textarea name="message" required maxLength={2000} rows={3} placeholder="Paste your forward in English or Hinglish" />
      </label>
      <label>Original message date (optional)<input name="original_message_date" type="date" /></label>
      <button className="primary" disabled={busy}>{busy ? "Checking announcements…" : "Check forward"}</button>
    </form>
    {error && <p role="alert" className="error">{error}</p>}
    {result && <section aria-live="polite"><h3>Overall verdict · {result.summary}</h3>
      {result.mode === "wording" && <p>Wording check · Compares exact announcement text, dates and rupee amounts. Paraphrases may be unverified.</p>}
      {result.claims.map((claim, i) => <div className="verifier-claim" key={i}>
        <p><strong>Claim {i + 1} · {claim.label}</strong></p>
        <p>{claim.original}</p>
        <p>{claim.reason} {claim.question}</p>
        {claim.evidence.map(e => <blockquote key={e.notice_id}>{e.excerpt}{" "}
          <Link className="text-link" href={"/post/" + e.notice_id}>Open announcement</Link>
          {" · "}<time dateTime={e.issue_date}>{new Date(e.issue_date).toLocaleString("en-IN", {timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short"})}</time>
        </blockquote>)}
      </div>)}
    </section>}
  </div>;
}
