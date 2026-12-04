"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { dmChanged, dmClient } from "./DmEvents";
import type { ChatRow, ChatMessage, ChatPerson } from "@/lib/dm-types";

type Outgoing = { id: string; body: string; failed: boolean };
const merge = (a: ChatMessage[], b: ChatMessage[]) =>
  [...new Map([...a, ...b].map((m) => [m.seq, m])).values()].sort(
    (x, y) => x.seq - y.seq,
  );

export function Conversation({
  viewer,
  suspended,
  chat,
  person,
  opened,
  back,
}: {
  viewer: string;
  suspended: boolean;
  chat?: string;
  person: ChatPerson | null;
  opened: (id: string) => void;
  back: () => void;
}) {
  const [thread, setThread] = useState<ChatRow | null>(null),
    [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState(""),
    [out, setOut] = useState<Outgoing | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [older, setOlder] = useState(false);
  const [newBelow, setNewBelow] = useState(false),
    [follow, setFollow] = useState(true);
  const [report, setReport] = useState<number | null>(null),
    [reason, setReason] = useState(""),
    [notice, setNotice] = useState("");
  const pane = useRef<HTMLDivElement>(null),
    latest = useRef(0),
    generation = useRef(0),
    alive = useRef(true);
  const prepend = useRef<number | null>(null),
    atBottom = useRef(true),
    scrollEnd = useRef(false),
    sending = useRef(false);
  const read = useRef(0);
  const refresh = useCallback(async () => {
    if (!chat) return;
    const ticket = ++generation.current;
    const db = dmClient();
    const initial = latest.current === 0;
    const after = latest.current;
    const [meta, history] = await Promise.all([
      db.rpc("dm_inbox", { only_chat: chat }),
      db.rpc("dm_history", { chat, after_seq: after || null }),
    ]);
    if (!alive.current || ticket !== generation.current) return;
    if (meta.error || history.error) {
      setError("Could not load this conversation.");
      return;
    }
    if (!meta.data.length) {
      setError("Conversation unavailable.");
      return;
    }
    const row = meta.data[0] as ChatRow;
    setThread(row);
    let batch = history.data as ChatMessage[];
    if (initial) {
      setOlder(batch.length > 50);
      batch = batch.slice(0, 50);
    }
    let chunk = batch,
      added = [...chunk];
    while (!initial && chunk.length === 51) {
      const next = await db.rpc("dm_history", {
        chat,
        after_seq: chunk[chunk.length - 1].seq,
      });
      if (!alive.current || ticket !== generation.current) return;
      if (next.error) {
        setError("Messages could not refresh.");
        return;
      }
      chunk = next.data as ChatMessage[];
      added = added.concat(chunk);
    }
    if (added.length) {
      latest.current = Math.max(latest.current, ...added.map((m) => m.seq));
      scrollEnd.current = initial || atBottom.current;
      if (!scrollEnd.current) setNewBelow(true);
      setMessages((m) => merge(m, added));
      setOut((current) =>
        added.some((m) => m.client_id === current?.id) ? null : current,
      );
    }
  }, [chat]);
  useEffect(() => {
    alive.current = true;
    void refresh();
    window.addEventListener("dm-update", refresh);
    return () => {
      alive.current = false;
      window.removeEventListener("dm-update", refresh);
    };
  }, [refresh]);
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return;
    if (prepend.current !== null) {
      el.scrollTop += el.scrollHeight - prepend.current;
      prepend.current = null;
    } else if (scrollEnd.current) {
      el.scrollTop = el.scrollHeight;
      scrollEnd.current = false;
    }
  }, [messages, out]);
  useEffect(() => {
    async function mark() {
      const seq = messages.at(-1)?.seq;
      if (
        !chat ||
        !seq ||
        !follow ||
        thread?.status !== "active" ||
        document.hidden ||
        !document.hasFocus() ||
        read.current >= seq
      )
        return;
      read.current = seq;
      const { error } = await dmClient().rpc("dm_control", {
        chat,
        operation: "read",
        upto: seq,
      });
      if (error) read.current = 0;
      else if (alive.current) dmChanged();
    }
    void mark();
    window.addEventListener("focus", mark);
    document.addEventListener("visibilitychange", mark);
    return () => {
      window.removeEventListener("focus", mark);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [chat, messages, thread?.status, follow]);
  const peer = thread?.peer ?? person?.id,
    handle = thread?.handle ?? person?.handle;
  async function send(entry: Outgoing) {
    if (!peer || sending.current) return;
    sending.current = true;
    scrollEnd.current = true;
    setOut({ ...entry, failed: false });
    setError("");
    setDraft("");
    try {
      const { data, error } = await dmClient().rpc("dm_send", {
        peer,
        nonce: entry.id,
        content: entry.body,
      });
      if (error) throw error;
      if (!alive.current) return;
      if (!chat) opened(data);
      dmChanged();
    } catch (e) {
      if (!alive.current) return;
      setOut({ ...entry, failed: true });
      setError(
        typeof e === "object" &&
          e &&
          "message" in e &&
          String(e.message).includes("limit reached")
          ? "New chat limit reached. Try again later."
          : "Couldn’t send this message. Contact may be unavailable.",
      );
    } finally {
      sending.current = false;
    }
  }
  async function control(operation: string) {
    if (!chat || busy) return;
    setBusy(true);
    setError("");
    const previous = thread;
    if (thread) {
      const stopped = operation === "stop" || operation === "block" ||
        (operation !== "resume" && thread.stopped);
      const status = operation === "decline" ? "declined" :
        operation === "accept" || operation === "reopen" ? "active" : thread.status;
      setThread({ ...thread, status, stopped, can_send: status === "active" && !stopped && thread.can_send });
    }
    const { error } =
      operation === "block"
        ? await dmClient().from("blocks").insert({ blocked_id: peer })
        : await dmClient().rpc("dm_control", { chat, operation });
    setBusy(false);
    if (error && !(operation === "block" && error.code === "23505")) {
      setThread(previous);
      setError("This action is unavailable.");
    } else {
      setNotice(
        operation === "block" ? "Account blocked." : "Conversation updated.",
      );
      dmChanged();
    }
  }
  async function loadOlder() {
    if (!chat || busy || !messages.length) return;
    setBusy(true);
    const { data, error } = await dmClient().rpc("dm_history", {
      chat,
      before_seq: messages[0].seq,
    });
    setBusy(false);
    if (error) {
      setError("Older messages could not load.");
      return;
    }
    prepend.current = pane.current?.scrollHeight ?? null;
    setOlder(data.length > 50);
    setMessages((m) => merge(m, data.slice(0, 50)));
  }
  const writable = !suspended && (thread ? thread.can_send : !!person);
  return (
    <>
      <div className="dm-head">
        <button className="quiet" onClick={back}>
          Back
        </button>
        <h2>{handle ? "@" + handle : "Conversation"}</h2>
        {thread && (
          <details className="dm-options">
            <summary>Options</summary>
            <div className="menu stack">
              <button
                className="quiet"
                disabled={busy}
                onClick={() => control(thread.stopped ? "resume" : "stop")}
              >
                {thread.stopped ? "Resume messages" : "Stop messages"}
              </button>
              <button
                className="quiet"
                disabled={busy}
                onClick={() => control("block")}
              >
                Block account
              </button>
            </div>
          </details>
        )}
      </div>
      <div
        className="dm-log"
        ref={pane}
        onScroll={() => {
          const e = pane.current;
          if (!e) return;
          atBottom.current = e.scrollHeight - e.scrollTop - e.clientHeight < 48;
          setFollow(atBottom.current);
          if (atBottom.current) setNewBelow(false);
        }}
      >
        {older && (
          <button className="quiet" disabled={busy} onClick={loadOlder}>
            Older messages
          </button>
        )}
        {messages.map((m) => (
          <article
            className={"dm-message" + (m.sender === viewer ? " mine" : "")}
            key={m.seq}
          >
            <p>{m.body}</p>
            <footer>
              <time dateTime={m.sent_at}>
                {new Date(m.sent_at).toLocaleString("en-IN", {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </time>
              {m.sender === viewer &&
              thread?.seen_seq &&
              m.seq <= thread.seen_seq
                ? " · Seen"
                : null}
              {m.sender !== viewer && (
                <button
                  className="quiet"
                  onClick={() => {
                    setReport(m.seq);
                    setReason("");
                  }}
                >
                  Report
                </button>
              )}
            </footer>
          </article>
        ))}
        {out && (
          <article className="dm-message mine">
            <p>{out.body}</p>
            <small>{out.failed ? "Failed to send" : "Sending…"}</small>
            {out.failed && (
              <div>
                <button className="quiet" onClick={() => send(out)}>
                  Retry
                </button>{" "}
                <button
                  className="quiet"
                  onClick={() => {
                    setDraft(out.body);
                    setOut(null);
                  }}
                >
                  Edit draft
                </button>
              </div>
            )}
          </article>
        )}
      </div>
      {newBelow && (
        <button
          className="quiet"
          onClick={() => {
            if (pane.current)
              pane.current.scrollTop = pane.current.scrollHeight;
          }}
        >
          New messages ↓
        </button>
      )}
      {report !== null && (
        <form
          className="stack dm-pad"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const { error } = await dmClient().rpc("dm_report", {
              item: report,
              why: reason,
            });
            setBusy(false);
            if (error) setError("Report could not be sent.");
            else {
              setReport(null);
              setNotice("Message reported for moderator review.");
            }
          }}
        >
          <label>
            Report this message
            <input
              required
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for reporting"
            />
          </label>
          <small>
            The moderator receives the selected message and your reason.
          </small>
          <div>
            <button className="primary" disabled={busy}>
              Send report
            </button>{" "}
            <button
              type="button"
              className="quiet"
              onClick={() => setReport(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {thread?.status === "pending" && (
        <div className="dm-pad">
          {thread.incoming ? (
            <>
              <p>Message request from @{handle}</p>
              <button
                className="primary"
                disabled={busy || suspended}
                onClick={() => control("accept")}
              >
                Accept
              </button>{" "}
              <button
                className="quiet"
                disabled={busy}
                onClick={() => control("decline")}
              >
                Decline
              </button>
            </>
          ) : (
            "Waiting for the recipient to accept."
          )}
        </div>
      )}
      {thread?.status === "declined" && (
        <div className="dm-pad">
          {thread.incoming ? (
            <button
              className="quiet"
              disabled={busy || suspended}
              onClick={() => control("reopen")}
            >
              Reopen conversation
            </button>
          ) : (
            "Contact unavailable."
          )}
        </div>
      )}
      {thread?.status === "active" && !writable && (
        <p className="dm-pad muted">
          {thread.stopped
            ? "You stopped messages in this chat."
            : "Messaging unavailable."}
        </p>
      )}
      {writable && (
        <form
          className="dm-compose"
          onSubmit={(e) => {
            e.preventDefault();
            if (!out && draft.trim())
              void send({
                id: crypto.randomUUID(),
                body: draft.trim(),
                failed: false,
              });
          }}
        >
          <textarea
            aria-label="Message"
            placeholder="Write a message"
            rows={2}
            maxLength={2000}
            disabled={!!out}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="primary" disabled={!draft.trim() || !!out}>
            Send
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="error dm-pad">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice dm-pad">
          {notice}
        </p>
      )}
    </>
  );
}
