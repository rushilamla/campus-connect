"use client";
import { postDecision } from "@/lib/post-decision";
import Link from "next/link";
import { createContext, useContext, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { useMutations } from "./Mutations";
import { useRouter, unstable_rethrow } from "next/navigation";
import type { Result } from "@/app/actions";

const Pending = createContext<string | null>(null);
export function useFormPending() {
  return useContext(Pending) !== null;
}
export function Submit({
  children,
  className = "primary",
  pendingLabel = "Saving…",
}: {
  children: React.ReactNode;
  className?: string;
  pendingLabel?: string;
}) {
  const label = useContext(Pending);
  const { pending } = useFormStatus();
  return (
    <button
      className={className}
      aria-busy={!!label || pending}
      disabled={!!label || pending}
    >
      {label || (pending ? pendingLabel : children)}
    </button>
  );
}
export function Form({
  action,
  fields = {},
  onReset,
  children,
  className,
}: {
  action: (
    s: Result,
    f: FormData,
    progress?: (label: string) => void,
  ) => Promise<Result>;
  fields?: Record<string, string>;
  onReset?: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  const [result, setResult] = useState<Result>({});
  const [pending, setPending] = useState<string | null>(null);
  const [checkTime, setCheckTime] = useState<number | null>(null);
  const [statusHref, setStatusHref] = useState("");
  const [orderHint, setOrderHint] = useState(false);
  const mutations = useMutations();
  const router = useRouter();
  const active = useRef(false);
  const attempt = useRef<{signature: string; id: string} | null>(null);
  const previous = useRef<{id: string; version: number} | null>(null);
  return (
    <Pending.Provider value={pending}>
      <form
        method="post"
        onInput={event => {
          const input = event.target;
          if ((fields.kind === "campus" || fields.op === "comment") &&
              input instanceof HTMLTextAreaElement && input.name === "body") {
            setOrderHint(/by order of|registrar.{0,12}order|आदेशानुसार/i.test(input.value));
          }
        }}
        onReset={onReset}
        className={className}
        onSubmit={async (e) => {
          e.preventDefault();
          if (active.current) return;
          const form = e.currentTarget,
            data = new FormData(form),
            op = fields.op;
          const image = data.get("image");
          const queued = !!fields.kind || op === "comment";
          if (queued) {
            const signature = JSON.stringify([fields, data.get("body"), image instanceof File && [image.name, image.size, image.lastModified]]);
            if (attempt.current?.signature !== signature) attempt.current = {signature, id: crypto.randomUUID()};
            data.set("submission_id", attempt.current.id);
            if (previous.current) data.set("previous_version", String(previous.current.version));
          }
          const label =
            image instanceof File && image.size
              ? "Uploading…"
              : fields.kind || op === "comment"
                ? "Posting…"
                : op?.startsWith("report")
                  ? "Sending…"
                  : op?.startsWith("delete")
                    ? "Deleting…"
                    : "Saving…";
          active.current = true;
          const started = performance.now();
          const isText = queued && !(image instanceof File && image.size);
          setCheckTime(isText ? 0 : null);
          setStatusHref("");
          const timer = isText ? window.setInterval(() => setCheckTime((performance.now() - started) / 1000), 100) : undefined;
          setPending(label);
          setResult({});
          const settle = queued ? undefined : mutations?.begin(fields, data);
          try {
            let response = fields.kind
              ? await action({}, data, setPending)
              : await action({}, data);
            if (response.checking) {
              setPending("Checking…");
              const id = response.checking;
              const decision = await postDecision(id, isText ? started + 2000 : undefined);
              if (decision.result.queued || decision.result.error) {
                const href = "/submissions?check=" + encodeURIComponent(id) +
                  "&from=" + encodeURIComponent(location.pathname + location.search);
                setStatusHref(href);
                router.prefetch(href);
              }
              previous.current = decision.version ? {id, version:decision.version} : null;
              response = decision.result;
              performance.measure(decision.background ? "campus.text.background" : isText ? "campus.text.decision" : "campus.image.decision",
                {start:started, end:performance.now()});
            }
            if (response.returnToFeed) {
              settle?.(response);
              router.replace("/");
              router.refresh();
              return;
            }
            setResult(response);
            if (!response.error) {
              attempt.current = null;
              setOrderHint(false);
              form.reset();
              if (queued && !response.queued) router.refresh();
              if (!response.queued && (fields.kind || ["comment", "delete-comment", "delete-post", "block"].includes(op)))
                window.dispatchEvent(new CustomEvent("campus-content-changed", {detail: {...fields, published: response.published, reply: response.reply}}));
            }
            settle?.(response);
          } catch (error) {
            settle?.({ error: "Could not save. Please try again." });
            unstable_rethrow(error);
            setResult({
              error: "Couldn’t save. Your draft is here. Try again.",
            });
          } finally {
            window.clearInterval(timer);
            if (isText) setCheckTime((performance.now() - started) / 1000);
            active.current = false;
            setPending(null);
          }
        }}
      >
        {Object.entries(fields).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {children}
        {(fields.kind || fields.op === "comment") && <small className="check-timing" aria-live="off">
          {checkTime !== null && <>{pending ? "Checking text" : "Response time"} · {checkTime.toFixed(1)} s</>}
        </small>}
        {orderHint && <small className="panel" role="status">Only Announcements can issue college orders. You can ask a question or link the official notice.</small>}
        {result.error && (
          <p role="alert" className="error">
            {result.error}
            {statusHref && <> <Link className="text-link" prefetch={true} href={statusHref}>View submission status</Link></>}
          </p>
        )}
        {result.message && (
          <p role="status" className="notice">
            {result.message}
            {statusHref && <> <Link className="text-link" prefetch={true} href={statusHref}>View submission status</Link></>}
          </p>
        )}
      </form>
    </Pending.Provider>
  );
}
