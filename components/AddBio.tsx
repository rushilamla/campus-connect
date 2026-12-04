"use client";
import { useState } from "react";
import { addBio } from "@/app/profile/actions";
import type { Person } from "@/lib/profile";

export function AddBio({ saved }: { saved: (person: Person) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return <p className="profile-bio"><button className="text-link" onClick={() => setOpen(true)}>Add bio</button></p>;
  return <form className="stack bio-form" onSubmit={async event => {
    event.preventDefault();
    if (busy || !draft.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await addBio(draft);
      if (result.person) saved(result.person);
      else setError(result.error);
    } catch {
      setError("Could not save your bio. Try again.");
    } finally { setBusy(false); }
  }}>
    <label>Bio<textarea autoFocus name="bio" rows={3} required readOnly={busy} value={draft}
      onChange={event => setDraft(Array.from(event.target.value).slice(0, 160).join(""))} /></label>
    <small>{Array.from(draft).length}/160</small>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="profile-buttons">
      <button type="button" className="quiet" disabled={busy} onClick={() => {
        setOpen(false); setDraft(""); setError("");
      }}>Cancel</button>
      <button className="primary" disabled={busy || !draft.trim()}>{busy ? "Saving…" : "Save bio"}</button>
    </div>
  </form>;
}
