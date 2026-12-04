"use client";
import { useActionState, useState } from "react";
import { requestCode, type Result } from "@/app/actions";
import { createBrowserClient } from "@supabase/ssr";
import { url, key } from "@/lib/config";
import { Submit } from "./Form";

async function verifyCode(_: Result, form: FormData): Promise<Result> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const token = String(form.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d+$/.test(token)) return { error: "Enter the numeric code from your latest email." };
  try {
    const db = createBrowserClient(url!, key!);
    const { data, error } = await db.auth.verifyOtp({ email, token, type: "email" });
    if (error || !data.session) {
      if (error?.status === 429) return { error: "Too many attempts. Wait a minute before verifying again." };
      if (error && (!error.status || error.status >= 500))
        return { error: "Verification is temporarily unavailable. Please try again." };
      return { error: "That code is invalid or expired. Use the latest email or request a new code." };
    }
    // Start the authenticated page request after the browser has saved the session cookies.
    window.location.replace("/");
    return {};
  } catch {
    return { error: "Could not reach sign-in. Check your connection and try again." };
  }
}
export function Login() {
  const [attempt, setAttempt] = useState(0);
  return <LoginAttempt key={attempt} restart={() => setAttempt(attempt + 1)} />;
}
function LoginAttempt({ restart }: { restart: () => void }) {
  const [sent, send] = useActionState(requestCode, {}),
    [verified, verify] = useActionState(verifyCode, {});
  return sent.email ? (
    <form key="verify" action={verify} className="stack">
      <h1>Check your inbox</h1>
      <p>Enter the code sent to {sent.email}.</p>
      <input type="hidden" name="email" value={sent.email} />
      <label>
        Sign-in code
        <input
          name="code"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
        />
      </label>
      <Submit pendingLabel="Verifying...">Verify code</Submit>
      {verified.error && (
        <p role="alert" className="error">
          {verified.error}
        </p>
      )}
      <button type="button" className="quiet" onClick={restart}>
        Request a new code or change email
      </button>
    </form>
  ) : (
    <form key="send" action={send} className="stack">
      <h1>Sign in to Campus Connect</h1>
      <p>Use your MIET Jammu email to access the campus feed.</p>
      <label>
        College email
        <input
          name="email"
          type="email"
          placeholder="you@mietjammu.in"
          required
          autoComplete="email"
        />
      </label>
      <Submit pendingLabel="Sending...">Send sign-in code</Submit>
      {sent.error && (
        <p role="alert" className="error">
          {sent.error}
        </p>
      )}
    </form>
  );
}
