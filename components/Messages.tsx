"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatRow, ChatPerson } from "@/lib/dm-types";
import { dmClient } from "./DmEvents";
import { Conversation } from "./Conversation";
import { Avatar } from "./Community";
import type { InboxCache } from "./inbox-cache";

type Folder = "inbox" | "requests" | "declined";
type Panel = "list" | "new";

export function Messages({
  inbox,
  viewer,
  suspended,
  chat,
  to,
}: {
  inbox: InboxCache;
  viewer: string;
  suspended: boolean;
  chat?: string;
  to?: string;
}) {
  const router = useRouter();
  const [folder, setFolder] = useState<Folder>("inbox");
  const [panel, setPanel] = useState<Panel>(to ? "new" : "list");
  const [person, setPerson] = useState<ChatPerson | null>(null);
  const [rows, setRows] = useState<ChatRow[]>(() => inbox.rows?.slice(0, 30) ?? []);
  const [more, setMore] = useState(() => (inbox.rows?.length ?? 0) > 30);
  const [requests, setRequests] = useState(0);
  const [loaded, setLoaded] = useState(() => inbox.rows !== null);
  const [error, setError] = useState("");
  const version = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const cachedFolders = useRef(new Map<Folder, { rows: ChatRow[]; more: boolean }>());
  const pages = useRef(1);
  const positionKey = "dm-list-position:" + viewer;
  const restorePosition = useRef(false);
  function remember() {
    scroll.current = list.current?.scrollTop ?? 0;
    try {
      sessionStorage.setItem(
        positionKey,
        JSON.stringify({ folder, top: scroll.current, pages: pages.current }),
      );
    } catch {}
  }
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(positionKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!["inbox", "requests", "declined"].includes(saved.folder)) return;
      scroll.current = Number(saved.top) || 0;
      pages.current = Math.max(1, Number(saved.pages) || 1);
      restorePosition.current = true;
      const timer = setTimeout(() => setFolder(saved.folder), 0);
      return () => clearTimeout(timer);
    } catch {}
  }, [positionKey]);
  const refresh = useCallback(async () => {
    const ticket = ++version.current;
    const db = dmClient();
    const merged: ChatRow[] = [];
    let moreRows = false;
    for (let i = 0; i < pages.current; i++) {
      const last = merged.at(-1);
      const result = folder === "inbox" && i === 0
        ? await inbox.read().then(data => ({ data, error: null }), error => ({ data: null, error }))
        : await db.rpc("dm_inbox", {
        folder,
        before_time: last?.updated_at ?? null,
        before_id: last?.id ?? null,
      });
      if (ticket !== version.current) return;
      if (result.error) {
        setError("Your conversations could not load.");
        return;
      }
      const batch = result.data as ChatRow[];
      merged.push(...batch.slice(0, 30));
      moreRows = batch.length > 30;
      if (!moreRows) break;
    }
    const rows = [...new Map(merged.map((r) => [r.id, r])).values()];
    cachedFolders.current.set(folder, { rows, more: moreRows });
    setRows(rows);
    setMore(moreRows);
    setLoaded(true);
    setError("");
    const count = await db.rpc("dm_counts");
    if (ticket === version.current && count.data)
      setRequests(count.data.requests);
  }, [folder, inbox]);
  useEffect(() => {
    const timer = window.setTimeout(refresh, 0);
    window.addEventListener("dm-update", refresh);
    const sequence = version;
    return () => {
      clearTimeout(timer);
      ++sequence.current;
      window.removeEventListener("dm-update", refresh);
    };
  }, [refresh]);
  useEffect(() => {
    if (!chat && list.current) list.current.scrollTop = scroll.current;
  }, [chat]);
  useEffect(() => {
    if (loaded && !chat && restorePosition.current && list.current) {
      list.current.scrollTop = scroll.current;
      restorePosition.current = false;
    }
  }, [loaded, chat, rows]);

  function selectFolder(next: Folder) {
    if (next === folder) {
      void refresh();
      return;
    }
    ++version.current;
    pages.current = 1;
    const previous = cachedFolders.current.get(next);
    setRows(previous?.rows.slice(0, 30) ?? []);
    setMore(Boolean(previous && (previous.more || previous.rows.length > 30)));
    setLoaded(Boolean(previous));
    setError("");
    setFolder(next);
  }
  function open(id: string) {
    remember();
    setPerson(null);
    setPanel("list");
    router.push("/messages/" + id, { scroll: false });
  }
  async function choose(p: ChatPerson) {
    const { data, error } = await dmClient().rpc("dm_inbox", {
      only_peer: p.id,
    });
    if (error) {
      setError("Could not open this chat.");
      return;
    }
    if (data?.length) {
      open(data[0].id);
      return;
    }
    setPerson(p);
    setPanel("list");
    if (chat) router.push("/messages", { scroll: false });
  }
  function show(p: Panel) {
    setPerson(null);
    setPanel(p);
    if (chat || to) router.push("/messages", { scroll: false });
  }
  const inThread = !!(chat || person);
  return (
    <div className={"dm-layout" + (inThread ? " dm-selected" : "")}>
      <section className="dm-list" aria-label="Message inbox" ref={list}>
        <div className="dm-head">
          <h1>Messages</h1>
        </div>
        {panel === "new" ? (
          <FindPerson
            initial={to ?? ""}
            choose={choose}
            close={() => show("list")}
          />
        ) : (
          <>
            <div className="dm-toolbar">
              {(["inbox", "requests"] as const).map((f) => (
                <button
                  key={f}
                  aria-pressed={f === folder}
                  onClick={() => selectFolder(f)}
                >
                  {f === "inbox"
                    ? "Inbox"
                    : "Requests" + (requests ? " (" + requests + ")" : "")}
                </button>
              ))}
              {!suspended && (
                <button className="primary" onClick={() => show("new")}>
                  New message
                </button>
              )}
            </div>
            {folder !== "inbox" && (
              <button
                className="quiet dm-pad"
                onClick={() => selectFolder(folder === "requests" ? "declined" : "requests")}
              >
                {folder === "requests"
                  ? "Declined requests"
                  : "Back to requests"}
              </button>
            )}
            {!error && !rows.length && (
              <p className="dm-pad muted">
                {loaded
                  ? "No " +
                    (folder === "inbox"
                      ? "conversations"
                      : folder === "requests"
                        ? "message requests"
                        : "declined requests") +
                    " yet."
                  : "Loading conversations…"}
              </p>
            )}
            {rows.map((r) => (
              <Link
                key={r.id}
                href={"/messages/" + r.id}
                scroll={false}
                className="dm-row"
                aria-current={chat === r.id ? "page" : undefined}
                onClick={() => {
                  remember();
                  setPerson(null);
                }}
              >
                <Avatar handle={r.handle} />
                <span>
                  <strong>@{r.handle}</strong>
                  <small>{r.preview}</small>
                </span>
                <div>
                  <time>
                    {new Date(r.updated_at).toLocaleDateString("en-IN", {
                      month: "short",
                      day: "numeric",
                    })}
                  </time>
                  {r.unread > 0 && r.status === "active" && (
                    <b aria-label={r.unread + " unread"}>{r.unread}</b>
                  )}
                </div>
              </Link>
            ))}
            {more && (
              <button
                className="quiet dm-pad"
                onClick={() => {
                  pages.current++;
                  void refresh();
                }}
              >
                Older conversations
              </button>
            )}
          </>
        )}
        {error && (
          <p className="error dm-pad" role="alert">
            {error}{" "}
            <button className="quiet" onClick={() => void refresh()}>
              Retry
            </button>
          </p>
        )}
      </section>
      <section className="dm-thread" aria-label="Conversation">
        {inThread ? (
          <Conversation
            key={chat ?? person?.id}
            viewer={viewer}
            suspended={suspended}
            chat={chat}
            person={person}
            back={() => {
              setPerson(null);
              setPanel("list");
              router.push("/messages", { scroll: false });
            }}
            opened={open}
          />
        ) : (
          <p className="dm-pad muted">
            Select a conversation to read your messages.
          </p>
        )}
      </section>
    </div>
  );
}

function FindPerson({
  initial,
  choose,
  close,
}: {
  initial: string;
  choose: (p: ChatPerson) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState(initial);
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [info, setInfo] = useState("");
  useEffect(() => {
    let active = true;
    const prefix = query.trim().replace(/^@/, "");
    const timer = setTimeout(async () => {
      if (!prefix) {
        setPeople([]);
        setInfo("");
        return;
      }
      const { data, error } = await dmClient().rpc("dm_find", { prefix });
      if (active) {
        setPeople(data ?? []);
        setInfo(
          error
            ? "Search unavailable."
            : data?.length
              ? ""
              : "No matching members.",
        );
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  return (
    <div className="dm-pad stack">
      <button className="quiet" onClick={close}>
        Back to inbox
      </button>
      <label>
        Find a campus member
        <input
          autoFocus
          value={query}
          maxLength={21}
          placeholder="@handle"
          onChange={(e) => {
            setQuery(e.target.value);
            setPeople([]);
          }}
        />
      </label>
      {info && <p role="status">{info}</p>}
      {people.map((p) => (
        <button className="dm-row" key={p.id} onClick={() => choose(p)}>
          <Avatar handle={p.handle} />
          <span>
            @{p.handle}
            <small>{p.role}</small>
          </span>
        </button>
      ))}
    </div>
  );
}
