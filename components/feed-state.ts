import type { Post } from "@/lib/posts";
import type { Reply } from "@/lib/thread";
import type { TrendData } from "@/lib/trending";
export type Tab = "campus" | "announcements" | "trending";
export type PageData = { rows: Post[] };
export type ThreadData = { post: Post; replies: Reply[] };
export function feedUrl(tab: Tab, cursor?: string, topic?: string) {
  const q = new URLSearchParams();
  if (tab !== "campus") q.set("tab", tab);
  if (tab === "trending" && topic) q.set("topic", topic);
  if (cursor) q.set("cursor", cursor);
  return "/" + (q.size ? "?" + q : "");
}
export type FeedData = PageData | TrendData;
type RecordData = FeedData | ThreadData;
type Item = {
  data?: RecordData;
  failed?: boolean;
  unavailable?: boolean;
  loading?: boolean;
  updated: number;
};
export class FeedState {
  private cache = new Map<string, Item>();
  private listeners = new Set<() => void>();
  private version = 0;
  constructor(
    private viewer: string,
    key: string,
    data: FeedData | null,
  ) {
    this.seed(key, data);
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  snapshot = () => this.version;
  private signal() {
    this.version++;
    this.listeners.forEach((f) => f());
  }
  get(key: string) {
    return this.cache.get(key);
  }
  preload(key: string, data: Promise<FeedData | null>) {
    if (this.cache.has(key)) return;
    const entry: Item = { loading: true, updated: 0 };
    this.cache.set(key, entry);
    void data.then(result => {
      if (this.cache.get(key) !== entry) return;
      if (result) this.seed(key, result);
      else {
        this.cache.delete(key);
        void this.load(key);
      }
    });
  }
  seed(key: string, data: FeedData | null) {
    this.cache.set(key, { data: data ?? undefined, failed: !data, updated: Date.now() });
    this.signal();
  }
  post(id: string) {
    for (const item of this.cache.values()) {
      if (item.data && "rows" in item.data) {
        const p = item.data.rows.find((p) => p.id === id);
        if (p) return p;
      }
    }
  }
  clear() {
    this.cache.clear();
    this.signal();
  }
  updateReply(post: string, reply?: Reply, deleted?: string) {
    const thread = this.cache.get("/post/" + post)?.data;
    if (!thread || !("replies" in thread)) return;
    const replies = thread.replies.filter(row => row.id !== deleted && row.id !== reply?.id);
    if (reply) replies.push(reply);
    const comments = [{ count: replies.length }];
    for (const [key, item] of this.cache) {
      const data = item.data;
      if (data && "rows" in data && data.rows.some(p => p.id === post)) {
        this.cache.set(key, { ...item, loading: false, updated: 0,
          data: { rows: data.rows.map(p => p.id === post ? { ...p, comments } : p) } });
      } else if (data && "post" in data && data.post.id === post) {
        this.cache.set(key, { ...item, loading: false, updated: 0,
          data: { post: { ...data.post, comments }, replies } });
      }
    }
    this.signal();
  }
  removeContent(post?: string, author?: string) {
    for (const [key, item] of this.cache) {
      let data = item.data;
      const hidden = (p: Post) => p.id === post || p.author_id === author;
      if (data && "rows" in data) data = { rows: data.rows.filter(p => !hidden(p)) };
      else if (data && "post" in data) {
        if (hidden(data.post)) {
          this.cache.set(key, { unavailable: true, failed: true, updated: Date.now() });
          continue;
        }
        data = { ...data, replies: data.replies.filter(c => c.author_id !== author) };
      } else if (data && "threads" in data) {
        data = author ? undefined : { threads: data.threads.filter(t => t.post_id !== post) };
      }
      this.cache.set(key, { ...item, data, loading: false, updated: 0 });
    }
    this.signal();
  }
  markChanged(kind?: string, post?: string) {
    for (const [key, item] of this.cache) {
      const page = new URL(key, location.origin);
      const sameFeed = page.pathname === "/" && (page.searchParams.get("tab") === "announcements" ? "announcement" : "campus") === kind;
      if (sameFeed || page.searchParams.get("tab") === "trending" || (post && (page.pathname === "/post/" + post || (item.data && "rows" in item.data && item.data.rows.some(row => row.id === post))))) {
        this.cache.set(key, {...item, loading: false, updated: 0});
      }
    }
  }
  async load(key: string, force = false) {
    const old = this.cache.get(key);
    if (old?.loading || (!force && old && Date.now() - old.updated < 30000))
      return;
    const item: Item = {
      ...old,
      loading: true,
      failed: false,
      updated: Date.now(),
    };
    this.cache.set(key, item);
    const url = new URL(key, location.origin);
    const q = url.searchParams;
    q.set("viewer", this.viewer);
    if (url.pathname.startsWith("/post/")) q.set("post", url.pathname.slice(6));
    try {
      const res = await fetch("/api/timeline?" + q, { cache: "no-store" });
      if (res.redirected || res.status === 409) {
        if (this.cache.get(key) === item) {
          this.clear();
          location.reload();
        }
        return;
      }
      if (!res.ok) {
        if (res.status === 404) {
          item.data = undefined;
          item.unavailable = true;
        }
        throw new Error();
      }
      const data: RecordData = await res.json();
      if (this.cache.get(key) === item) {
        item.data = data;
        item.unavailable = false;
        item.updated = Date.now();
      }
    } catch {
      item.failed = true;
    } finally {
      item.loading = false;
      if (this.cache.get(key) === item) this.signal();
    }
  }
}
