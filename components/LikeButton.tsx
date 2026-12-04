"use client";
import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from "react";

import { Icon } from "./Icon";

type Value = { liked: boolean; count: number };
type Entry = {
  confirmed: Value;
  desired: boolean;
  view: Value;
  busy: boolean;
  retry: boolean | null;
};
class Likes {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private version = 0;
  snapshot = () => this.version;
  constructor(private viewer: string) {}
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };
  get = (id: string) => this.entries.get(id)?.view;
  failed = (id: string) => this.entries.get(id)?.retry != null;
  private paint(entry: Entry) {
    entry.view = {
      liked: entry.desired,
      count: Math.max(
        0,
        entry.confirmed.count +
          Number(entry.desired) -
          Number(entry.confirmed.liked),
      ),
    };
    this.version++;
    this.listeners.forEach((fn) => fn());
  }
  async change(id: string, base: Value, retry = false) {
    let entry = this.entries.get(id);
    if (!entry) {
      entry = {
        confirmed: base,
        desired: base.liked,
        view: base,
        busy: false,
        retry: null,
      };
      this.entries.set(id, entry);
    }
    entry.desired = retry ? (entry.retry ?? entry.desired) : !entry.desired;
    entry.retry = null;
    this.paint(entry);
    if (entry.busy) return;
    entry.busy = true;
    try {
      // One write per post at a time. Later taps update the destination immediately.
      do {
        const target = entry.desired;
        const res = await fetch("/api/likes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            viewer: this.viewer,
            post: id,
            liked: target,
          }),
        });
        if (!res.ok || (await res.json()).liked !== target) throw new Error();
        entry.confirmed = {
          liked: target,
          count:
            entry.confirmed.count +
            Number(target) -
            Number(entry.confirmed.liked),
        };
      } while (entry.desired !== entry.confirmed.liked);
      window.dispatchEvent(new Event("campus-like-saved"));
      return true;
    } catch {
      entry.retry = entry.desired;
      entry.desired = entry.confirmed.liked;
    } finally {
      entry.busy = false;
      this.paint(entry);
    }
  }
}
const LikeContext = createContext<Likes | null>(null);
export function LikeScope({
  viewer,
  children,
}: {
  viewer: string;
  children: React.ReactNode;
}) {
  const [store] = useState(() => new Likes(viewer));
  return <LikeContext.Provider value={store}>{children}</LikeContext.Provider>;
}
export function LikeButton({
  id,
  liked,
  count,
}: {
  id: string;
  liked: boolean;
  count: number;
}) {
  const store = useContext(LikeContext)!;
  function change(retry = false) {
    return store.change(id, value, retry);
  }
  const value = useSyncExternalStore(
    store.subscribe,
    () => store.get(id),
    () => undefined,
  ) ?? { liked, count };
  return (
    <div>
      <button
        className={"metric" + (value.liked ? " liked" : "")}
        aria-label={(value.liked ? "Unlike" : "Like") + ", " + value.count}
        aria-pressed={value.liked}
        onClick={() => void change()}
      >
        <Icon name="heart" size={18} />
        {value.count}
      </button>
      {store.failed(id) && (
        <span className="error" role="alert">
          Couldn’t save.{" "}
          <button
            className="quiet"
            onClick={() => void change(true)}
          >
            Retry
          </button>
        </span>
      )}
    </div>
  );
}

export function useLikedPostIds() {
  const store = useContext(LikeContext)!;
  // The snapshot changes only when a like changes, including rollbacks.
  useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  return (id: string) => store.get(id)?.liked ?? true;
}
