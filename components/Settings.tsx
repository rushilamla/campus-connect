"use client";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from "react";
import { PageTitle } from "./Community";
import { dmClient, dmChanged } from "./DmEvents";
import { appearanceOptions, appearanceKey, type Preference } from "@/lib/appearance";

export function Settings({ appearance, navigate }: {
  appearance: boolean;
  navigate: (href: string) => void;
}) {
  return <>
    <PageTitle back>Settings</PageTitle>
    <nav className="tabs" aria-label="Settings sections" style={{
      "--tab-count": 2, "--tab-center": appearance ? 1.5 : 0.5,
    } as CSSProperties}>
      {["Messages", "Appearance"].map((label, index) => {
        const href = index ? "/settings?tab=appearance" : "/settings";
        return <Link key={href} href={href} aria-current={appearance === Boolean(index) ? "page" : undefined}
          onNavigate={event => { event.preventDefault(); navigate(href); }}>{label}</Link>;
      })}
    </nav>
    <section className="settings-panel" hidden={appearance}><MessageSettings /></section>
    {appearance && <section className="settings-panel stack">
      <h2>Appearance</h2>
      <p className="muted">These preferences apply to this browser.</p>
      <AppearanceSelect name="theme" label="Theme" />
      <AppearanceSelect name="textSize" label="Text size" />
      <AppearanceSelect name="motion" label="Motion" />
    </section>}
  </>;
}

function subscribe(notify: () => void) {
  window.addEventListener("appearance-change", notify);
  return () => window.removeEventListener("appearance-change", notify);
}

function AppearanceSelect({ name, label }: { name: Preference; label: string }) {
  const options = appearanceOptions[name];
  const fallback = Object.keys(options)[0];
  const value = useSyncExternalStore(subscribe,
    () => document.documentElement.dataset[name] || fallback, () => fallback);
  const [storageError, setStorageError] = useState(false);
  return <div className="appearance-field">
    <label htmlFor={"appearance-" + name}>{label}</label>
    <select id={"appearance-" + name} value={value} onChange={({ target }) => {
      document.documentElement.dataset[name] = target.value;
      window.dispatchEvent(new Event("appearance-change"));
      try {
        localStorage.setItem(appearanceKey + name, target.value);
        setStorageError(false);
      } catch { setStorageError(true); }
    }}>
      {Object.entries(options).map(([value, title]) =>
        <option key={value} value={value}>{title}</option>)}
    </select>
    {storageError && <small role="status">Applied for this visit. Browser storage is unavailable.</small>}
  </div>;
}

function MessageSettings() {
  const [mode, setMode] = useState("open"),
    [receipts, setReceipts] = useState(true),
    [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false),
    [info, setInfo] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void dmClient()
      .rpc("dm_preferences")
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data) setInfo("Settings could not load.");
        else {
          setMode(data.mode);
          setReceipts(data.receipts);
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setInfo("");
        const { error } = await dmClient().rpc("dm_preferences", {
          mode,
          show_receipts: receipts,
        });
        setBusy(false);
        setInfo(error ? "Could not save settings." : "Message settings saved.");
        if (!error) dmChanged();
      }}
    >
      <h2>Message settings</h2>
      {!loaded && !info && <p role="status">Loading message settings…</p>}
      {!loaded && info && <button type="button" className="quiet" onClick={() => {
        setInfo("");
        setAttempt(attempt + 1);
      }}>Retry loading</button>}
      <label>
        Who can start a chat with me?
        <select
          value={mode}
          disabled={!loaded || busy}
          onChange={(e) => { setMode(e.target.value); setInfo(""); }}
        >
          <option value="open">Open inbox</option>
          <option value="requests">Requests only</option>
          <option value="closed">No new messages</option>
        </select>
      </label>
      <p>Changes apply to new conversations.</p>
      <label>
        Read receipts
        <select
          value={String(receipts)}
          disabled={!loaded || busy}
          onChange={(e) => { setReceipts(e.target.value === "true"); setInfo(""); }}
        >
          <option value="true">On</option>
          <option value="false">Off</option>
        </select>
      </label>
      <p>Seen appears when both people allow read receipts.</p>
      <p>Chats are stored on the campus server. Moderators can review individual reported messages. Database administrators have technical access.</p>
      <button className="primary" disabled={!loaded || busy}>
        {busy ? "Saving…" : "Save settings"}
      </button>
      {info && <p role="status">{info}</p>}
    </form>
  );
}
