"use client";
import { TimelineSkeleton } from "./TimelineSkeleton";
import { FeedTabs } from "./FeedTabs";
import Link from "next/link";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createBrowserClient } from "@supabase/ssr";
import { url, key } from "@/lib/config";
import type { Reply } from "@/lib/thread";
import type { Post, Profile } from "@/lib/posts";
import { Composer, DateLabel, PageTitle, PostCard } from "./Community";
import { CampusAside } from "./CampusShell";
import { ThreadContent } from "./ThreadContent";
import { Icon } from "./Icon";
import { FeedState, feedUrl, type FeedData, type Tab } from "./feed-state";
import { hiddenPost, MutationError, MutationScope, useMutations } from "./Mutations";
import { Trending } from "./Trending";

function cursorOf(p: Post) {
  return p.created_at + "~" + p.id;
}
type FeedProps = {
  profile: Profile;
  initialTab: Tab;
  initialCursor?: string;
  initialTopic?: string;
  initialData: FeedData | null;
  preload: { section: Tab; data: Promise<FeedData | null> }[];
};
export function Feed(props: FeedProps) {
  return <MutationScope managesTimeline key={props.profile.id} profile={props.profile}><Timeline {...props} /></MutationScope>;
}
function Timeline({ profile, initialTab, initialCursor, initialTopic, initialData, preload }: FeedProps) {
  const changes = useMutations()!.changes;
  const initial = feedUrl(initialTab, initialCursor, initialTopic);
  const [store] = useState(
    () => new FeedState(profile.id, initial, initialData),
  );
  const [route, setRoute] = useState(initial);
  useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const positions = useRef(new Map<string, number>());
  const lastPages = useRef({
    campus: "/",
    announcements: "/?tab=announcements",
  });
  const lastFeed = useRef(initial);
  const restore = useRef<number | null>(null);
  const page = new URL(route, "http://local.invalid"),
    postId = page.pathname.startsWith("/post/") ? page.pathname.slice(6) : null;
  const item = store.get(route),
    failure = Boolean(item?.failed);
  const rows = item?.data && "rows" in item.data ? item.data.rows.filter(p => !hiddenPost(changes, p)) : undefined;
  const thread = item?.data && "post" in item.data ? item.data : undefined;
  const threadPost =
    postId && (thread?.post ?? (!item?.unavailable ? store.post(postId) : undefined));
  const announcements = postId
    ? Boolean(threadPost && threadPost.kind === "announcement")
    : page.searchParams.get("tab") === "announcements";
  const kind = announcements ? "announcement" : "campus";
  const trending = !postId && page.searchParams.get("tab") === "trending";
  const topic = page.searchParams.get("topic") || undefined;
  const tab = trending ? "trending" : announcements ? "announcements" : "campus";
  const trendData = item?.data && ("trends" in item.data || "threads" in item.data) ? item.data : undefined;
  const noticesData = store.get(feedUrl("announcements"));
  const notices =
    noticesData?.data && "rows" in noticesData.data
      ? noticesData.data.rows.filter(p => !hiddenPost(changes, p)).slice(0, 3)
      : undefined;
  const noticeError = noticesData?.failed;
  const retry = () => void store.load(route, true);
  function prefetchMatch(target: EventTarget | null) {
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>('a.trend-row, a.older, a[href^="/post/"]');
    if (link) void store.load(link.pathname + link.search);
  }

  useEffect(() => {
    store.seed(initial, initialData);
    for (const { section, data } of preload) store.preload(feedUrl(section), data);
  }, [store, initial, initialData, preload]);
  useEffect(() => {
    void store.load(route);
    if (!postId) {
      lastFeed.current = route;
      if (!trending) lastPages.current[announcements ? "announcements" : "campus"] = route;
      for (const other of ["campus", "announcements", "trending"] as const) {
        if (other !== tab) void store.load(feedUrl(other));
      }
    }
    function refresh() {
      if (document.visibilityState === "visible") void store.load(route);
    }
    const timer = trending && !topic ? window.setInterval(refresh, 300_000) : undefined;
    document.addEventListener("visibilitychange", refresh);
    function changed(event: Event) {
      const {kind, post, published, op, id, reply} = (event as CustomEvent<{reply?: Reply; op?: string; id?: string; kind?: string; post?: string; published?: Post}>).detail;
      if (published && published.author_id === profile.id) {
        const latest = feedUrl(published.kind === "announcement" ? "announcements" : "campus");
        const data = store.get(latest)?.data;
        const previous = data && "rows" in data ? data.rows : [];
        store.seed(latest, { rows: [published, ...previous.filter(row => row.id !== published.id)].slice(0, 11) });
        if (route.startsWith("/?") && kind === (announcements ? "announcement" : "campus") && new URL(route, location.origin).searchParams.has("cursor")) {
          window.history.pushState(null, "", latest);
          setRoute(latest);
          window.scrollTo(0, 0);
        }
      }
      if (post && (op === "comment" || op === "delete-comment")) store.updateReply(post, reply, id);
      if (op === "delete-post" || op === "block") {
        store.removeContent(post, op === "block" ? id : undefined);
        void store.load(feedUrl("announcements"));
      }
      store.markChanged(kind, post);
      void store.load(route);
      if (!announcements && kind === "announcement") void store.load(feedUrl("announcements"));
    }
    function back() {
      positions.current.set(route, window.scrollY);
      const next = location.pathname + location.search;
      if (location.pathname !== "/" && !location.pathname.startsWith("/post/")) return;
      restore.current = positions.current.get(next) ?? 0;
      setRoute(next);
    }
    window.addEventListener("popstate", back);
    window.addEventListener("focus", refresh);
    window.addEventListener("campus-content-changed", changed);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("popstate", back);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("campus-content-changed", changed);
    };
  }, [route, store, announcements, postId, tab, trending, topic, profile.id]);
  useEffect(() => {
    const db = createBrowserClient(url!, key!);
    const {
      data: { subscription },
    } = db.auth.onAuthStateChange((event, session) => {
      if (
        event === "SIGNED_OUT" ||
        (session?.user && session.user.id !== profile.id)
      ) {
        store.clear();
        window.location.replace("/");
      }
    });
    const checkAccount = async () => {
      const {data} = await db.auth.getSession();
      if (data.session?.user.id !== profile.id) {
        store.clear();
        location.replace("/");
      }
    };
    const restorePage = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    const original = history.scrollRestoration;
    history.scrollRestoration = "manual";
    window.addEventListener("focus", checkAccount);
    window.addEventListener("pageshow", restorePage);
    return () => {
      subscription.unsubscribe();
      history.scrollRestoration = original;
      window.removeEventListener("focus", checkAccount);
      window.removeEventListener("pageshow", restorePage);
    };
  }, [store, profile.id]);
  useLayoutEffect(() => {
    if (
      restore.current !== null &&
      (rows || trendData || threadPost || restore.current === 0)
    ) {
      window.scrollTo(0, restore.current);
      restore.current = null;
    }
  }, [route, rows, trendData, threadPost]);
  const navigate = useEffectEvent((e: MouseEvent) => {
    if (
      e.defaultPrevented || e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      !(e.target instanceof Element)
    )
      return;
    const a = e.target.closest("a");
    if (!a || a.target || a.origin !== location.origin) return;
    if (a.pathname !== "/" && !a.pathname.startsWith("/post/")) return;
    if (a.hash && a.hash !== "#new-post") return;
    e.preventDefault();
    let next = a.pathname + a.search;
    if (a.getAttribute("aria-label") === "Back to feed")
      next = lastFeed.current;
    else if (
      a.pathname === "/" &&
      new URL(a.href).searchParams.get("tab") !== "trending" &&
      !a.hash &&
      !new URL(a.href).searchParams.has("cursor")
    ) {
      const tab =
        new URL(a.href).searchParams.get("tab") === "announcements"
          ? "announcements"
          : "campus";
      if (trending || tab !== (announcements ? "announcements" : "campus"))
        next = lastPages.current[tab];
    }
    positions.current.set(route, window.scrollY);
    if (next !== route) {
      void store.load(next);
      restore.current = positions.current.get(next) ?? 0;
      history.pushState(null, "", next + a.hash);
      setRoute(next);
    }
    if (a.hash === "#new-post")
      requestAnimationFrame(() => document.getElementById("new-post")?.focus());
  });
  useEffect(() => {
    const handle = (event: MouseEvent) => navigate(event);
    document.addEventListener("click", handle, true);
    return () => document.removeEventListener("click", handle, true);
  }, []);
  const aside = (
    <>
      <section className="campus-card">
        <div className="campus-banner" aria-hidden="true" />
        <div className="campus-info">
          <h2>MIET Jammu</h2>
          <p>
            <Icon name="lock" size={14} />
            Private college community
          </p>
        </div>
      </section>
      {!announcements && (
        <section className="notice-card">
          <div className="notice-head">
            <Icon name="notice" />
            <h2>Announcements</h2>
          </div>
          {noticeError ? (
            <p>Announcements couldn’t load.</p>
          ) : notices?.length ? (
            notices.map((n) => (
              <Link key={n.id} className="notice-item" href={"/post/" + n.id}>
                <span>{n.body}</span>
                <DateLabel value={n.created_at} />
              </Link>
            ))
          ) : (
            <p>
              {notices ? "No announcements yet." : "Loading announcements..."}
            </p>
          )}
          <Link className="text-link" href="/?tab=announcements">
            View announcements
          </Link>
        </section>
      )}
    </>
  );
  return (
    <div onPointerOver={e => prefetchMatch(e.target)} onFocus={e => prefetchMatch(e.target)}>
      <CampusAside>{aside}</CampusAside>
      <MutationError />
        {postId ? (
          threadPost ? (
            <>
              <ThreadContent
                p={threadPost}
                profile={profile}
                comments={thread?.replies}
              />
              {failure && (
                <button className="quiet" onClick={retry}>
                  Retry loading replies
                </button>
              )}
            </>
          ) : item?.unavailable ? (
            <section className="column thread-view">
              <PageTitle back>Post</PageTitle>
              <p className="panel muted" role="status">Post unavailable.</p>
            </section>
          ) : failure ? (
            <p className="panel muted" role="status">
              Post unavailable. <button className="quiet" onClick={retry}>Retry</button>
            </p>
          ) : <TimelineSkeleton single />
        ) : (
          <>
            <PageTitle latest={!trending}>
              {trending ? "Trending on campus" : announcements ? "Announcements" : "Campus feed"}
            </PageTitle>
            <FeedTabs active={tab} />
            {trending ? <Trending key={route} topic={topic} data={trendData} failed={failure} retry={retry} /> : <>
            {profile.status === "suspended" ? (
              <p className="panel muted">
                Posting is suspended for this account.
              </p>
            ) : (
              (!announcements || profile.role === "announcer") && (
                <Composer key={kind} kind={kind} profile={profile} />
              )
            )}
            <div className="timeline-results" key={route + (rows ? ":ready" : ":pending")}>
              {rows && failure && <p className="panel muted" role="status">
                Couldn’t refresh the feed. <button className="quiet" onClick={retry}>Retry</button>
              </p>}
              {!rows && (failure ? (
                <p className="panel muted" role="status">
                  Feed could not load.{" "}
                    <button className="quiet" onClick={retry}>
                      Retry
                    </button>
                </p>
              ) : <TimelineSkeleton />)}
              {changes.flatMap(c => c.published?.kind === kind ? [
                <article key={c.token} className="post post-preview" aria-busy="true">
                  <div className="post-content"><strong>@{profile.handle}</strong><p className="body">{c.published.body}</p><small role="status">Posting...</small></div>
                </article>
              ] : [])}
              {rows?.slice(0, 10).map((p) => (
                <PostCard key={p.id} p={p} profile={profile} priorityImage={p.id === rows.find(row => row.image)?.id} />
              ))}
              {rows && !rows.length && !changes.some(c => c.published?.kind === kind) && (
                <section className="empty">
                  <Icon name={announcements ? "notice" : "reply"} size={28} />
                  <h2>
                    {announcements ? "No announcements yet" : "No posts yet"}
                  </h2>
                  <p>
                    {announcements
                      ? "Official notices from campus staff appear here."
                      : "Posts from your college community appear here."}
                  </p>
                </section>
              )}
              {rows && rows.length > 10 && (
                <Link
                  className="older"
                  href={{
                    pathname: "/",
                    query: {
                      tab: announcements ? "announcements" : "campus",
                      cursor: cursorOf(rows[9]),
                    },
                  }}
                >
                  Older posts
                </Link>
              )}
            </div>
            </>}
          </>
        )}

    </div>
  );
}
