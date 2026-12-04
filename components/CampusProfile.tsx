"use client";
import Link from "next/link";
import Image from "next/image";
import { ProfileEditor } from "./ProfileEditor";
import { AddBio } from "./AddBio";
import { Icon } from "./Icon";
import { useCallback, useEffect, useRef, useState } from "react";
import { setProfilePin } from "@/app/profile/actions";
import type { Activity, Person, Tab } from "@/lib/profile";
import type { Post, Profile } from "@/lib/posts";
import {
  Avatar,
  AuthorLink,
  DateLabel,
  PageTitle,
  PostCard,
} from "./Community";
import { hiddenPost, useMutations } from "./Mutations";
import { useLikedPostIds } from "./LikeButton";
import { TimelineSkeleton } from "./TimelineSkeleton";
const labels = {
  posts: "Posts",
  replies: "Replies",
  media: "Media",
  likes: "Likes",
};
const empty = {
  posts: "No posts yet.",
  replies: "No replies yet.",
  media: "No media yet.",
  likes: "No liked posts yet.",
};
function query(tab: Tab, cursor?: string) {
  const q = new URLSearchParams();
  if (tab !== "posts") q.set("tab", tab);
  if (cursor) q.set("cursor", cursor);
  return q.toString();
}
type Entry = { data: Activity | null; failed?: boolean; time: number };
export function CampusProfile({
  initialPerson,
  viewer,
  initial,
  preload,
  initialTab,
  initialCursor,
  initialEdit,
}: {
  initialPerson: Person;
  viewer: Profile;
  initial: Activity | null;
  preload: { tab: Tab; data: Promise<Activity | null> }[];
  initialTab: Tab;
  initialCursor?: string;
  initialEdit: boolean;
}) {
  const [person, setPerson] = useState(initialPerson);
  const [route, setRoute] = useState({
    tab: initialTab,
    cursor: initialCursor,
    editing: initialEdit,
  });
  const { tab, cursor, editing } = route;
  const base = "/profile/" + person.handle,
    key = query(tab, cursor);
  const own = person.id === viewer.id,
    canEdit = own && viewer.status === "active";
  useEffect(() => {
    function back() {
      if (location.pathname !== base) return;
      const params = new URLSearchParams(location.search);
      setRoute({
        tab: (params.get("tab") || "posts") as Tab,
        cursor: params.get("cursor") || undefined,
        editing: params.get("edit") === "1",
      });
    }
    window.addEventListener("popstate", back);
    window.addEventListener("campus-profile-navigation", back);
    return () => {
      window.removeEventListener("popstate", back);
      window.removeEventListener("campus-profile-navigation", back);
    };
  }, [base]);
  const [entries, setEntries] = useState<Record<string, Entry>>(() => ({
    [query(initialTab, initialCursor)]: {
      data: initial,
      failed: !initial,
      time: Date.now(),
    },
  }));
  const cache = useRef(entries),
    requests = useRef(new Map<string, symbol>());
  const [firstPages] = useState(() => new Map(preload.map(page => [query(page.tab), page.data])));
  const [notice, setNotice] = useState(""),
    [pinBusy, setPinBusy] = useState(false);
  const isLiked = useLikedPostIds(),
    changes = useMutations()?.changes ?? [];
  const load = useCallback(
    async (key: string, force = false) => {
      const old = cache.current[key];
      if (
        requests.current.has(key) ||
        (!force && old && Date.now() - old.time < 30000)
      )
        return;
      const token = Symbol();
      requests.current.set(key, token);
      const q = new URLSearchParams(key);
      q.set("handle", initialPerson.handle);
      q.set("viewer", viewer.id);
      let data: Activity | null = null;
      try {
        const pending = firstPages.get(key);
        firstPages.delete(key);
        if (pending && !force) data = await pending;
        if (!data) {
          const res = await fetch("/api/profile-activity?" + q, { cache: "no-store" });
          if (!res.ok || res.redirected) throw new Error();
          data = await res.json();
        }
      } catch {
        /* Show a retry in this panel. */
      }
      if (requests.current.get(key) !== token) return;
      requests.current.delete(key);
      cache.current = {
        ...cache.current,
        [key]: { data, failed: !data, time: Date.now() },
      };
      setEntries(cache.current);
    },
    [initialPerson.handle, viewer.id, firstPages],
  );
  useEffect(() => {
    for (const route of Array.from(firstPages.keys())) void load(route);
  }, [firstPages, load]);
  const refresh = useCallback(() => {
    requests.current.clear();
    firstPages.clear();
    cache.current = Object.fromEntries(
      Object.entries(cache.current).map(([route, entry]) => [
        route,
        { ...entry, time: 0 },
      ]),
    );
    void load(key, true);
  }, [key, load, firstPages]);
  useEffect(() => {
    void load(key);
    window.addEventListener("campus-content-changed", refresh);
    window.addEventListener("campus-like-saved", refresh);
    const focused = () => void load(key);
    window.addEventListener("focus", focused);
    return () => {
      window.removeEventListener("campus-content-changed", refresh);
      window.removeEventListener("campus-like-saved", refresh);
      window.removeEventListener("focus", focused);
    };
  }, [key, load, refresh]);
  function href(key: string) {
    return base + (key ? "?" + key : "");
  }
  function activityLink(next: string) {
    return {
      href: href(next),
      prefetch: false,
      onFocus: () => void load(next),
      onPointerEnter: () => void load(next),
      onNavigate: (e: { preventDefault: () => void }) => {
        e.preventDefault();
        if (next !== key) history.pushState(null, "", href(next));
        const q = new URLSearchParams(next);
        setRoute({
          tab: (q.get("tab") || "posts") as Tab,
          cursor: q.get("cursor") || undefined,
          editing: false,
        });
        void load(next);
      },
    };
  }
  function openEditor() {
    history.pushState({ profileEditor: true }, "", href(key) + (key ? "&" : "?") + "edit=1");
    setRoute((r) => ({ ...r, editing: true }));
  }
  function close() {
    setRoute((r) => ({ ...r, editing: false }));
    if (history.state?.profileEditor) history.back();
    else history.replaceState(null, "", href(key));
  }
  async function pin(post: Post) {
    setPinBusy(true);
    setNotice("");
    const next = person.pinned_post_id === post.id ? null : post.id;
    try {
      const result = await setProfilePin(next, person.pinned_post_id);
      if (result.error) {
        setNotice(result.error);
        return;
      }
      setPerson((p) => ({ ...p, pinned_post_id: next }));
      setNotice(next ? "Post pinned." : "Post unpinned.");
      refresh();
    } catch {
      setNotice("Could not update the pin. Try again.");
    } finally {
      setPinBusy(false);
    }
  }
  const item = entries[key],
    data = item?.data;
  const visible =
    data?.posts.filter(
      (p) => !hiddenPost(changes, p) && (tab !== "likes" || isLiked(p.id)),
    ) ?? [];
  const pinned =
    data?.pinned && !hiddenPost(changes, data.pinned) ? data.pinned : null;
  function card(p: Post) {
    const author =
      p.author_id === person.id
        ? { ...p, author: { ...p.author, ...person } }
        : p;
    return (
      <PostCard
        key={p.id}
        p={author}
        profile={viewer}
        extraAction={
          canEdit &&
          p.status === "approved" &&
          p.author_id === viewer.id && (
            <button
              className="quiet"
              disabled={pinBusy}
              onClick={() => void pin(p)}
            >
              {p.id === person.pinned_post_id ? "Unpin" : "Pin to profile"}
            </button>
          )
        }
      />
    );
  }
  return (
    <>
      <PageTitle back>{person.display_name || "@" + person.handle}</PageTitle>
      <div className="profile-cover">
        {person.cover_path && (
          <Image
            fill
            unoptimized
            alt=""
            src={
              "/api/profile-image?path=" + encodeURIComponent(person.cover_path)
            }
          />
        )}
      </div>
      <section className="profile-summary" aria-label="Profile details">
        <div className="profile-top">
          <Avatar handle={person.handle} path={person.avatar_path} />
          <div className="profile-actions">
            {canEdit && (
              <button
                className="profile-edit"
                onClick={() => openEditor()}
              >
                Edit profile
              </button>
            )}
          </div>
        </div>
        <h2>{person.display_name || person.handle}</h2>
        <span className="author-handle">@{person.handle}</span>
        {person.bio ? <p className="profile-bio">{person.bio}</p> : canEdit && (
          <AddBio saved={p => { setPerson(p); setNotice("Bio saved."); }} />
        )}
        <div className="profile-facts">
          {person.location && <span className="profile-location"><Icon name="location" size={16} />{person.location}</span>}
          {person.website && (
            <a
              className="text-link"
              href={person.website}
              target="_blank"
              rel="noopener noreferrer"
            >
              {person.website.replace(/^https?:\/\//i, "")}
            </a>
          )}
          <span>
            Joined{" "}
            {new Intl.DateTimeFormat("en", {
              month: "long",
              year: "numeric",
              timeZone: "Asia/Kolkata",
            }).format(new Date(person.created_at))}
          </span>
        </div>
      </section>
      {notice && (
        <p className="panel" role="status">
          {notice}
        </p>
      )}
      <nav className="tabs profile-tabs" aria-label="Profile activity">
        {(Object.keys(labels) as Tab[])
          .filter((t) => t !== "likes" || own)
          .map((t) => (
            <Link
              key={t}
              {...activityLink(query(t))}
              aria-current={tab === t ? "page" : undefined}
            >
              {labels[t]}
            </Link>
          ))}
      </nav>
      <section aria-label={labels[tab]}>
        {item?.failed ? (
          <div className="panel" role="alert">
            Activity could not load.{" "}
            <button className="quiet" onClick={() => void load(key, true)}>
              Retry
            </button>
          </div>
        ) : !data ? (
          <TimelineSkeleton />
        ) : (
          <>
            {pinned && (
              <>
                <div className="pin-label">Pinned post</div>
                {card(pinned)}
              </>
            )}
            {tab === "media" ? (
              <div className="profile-media">
                {visible.map((p) => (
                  <Link
                    key={p.id}
                    href={"/post/" + p.id}
                    aria-label={"View media from " + p.body.slice(0, 60)}
                  >
                    {p.image &&
                      (p.image_path?.endsWith(".mp4") ? (
                        <video
                          src={p.image}
                          muted
                          playsInline
                          preload="metadata"
                        />
                      ) : (
                        <Image fill unoptimized src={p.image} alt="" />
                      ))}
                  </Link>
                ))}
              </div>
            ) : (
              visible.map(card)
            )}
            {data.replies.map((r) => (
              <article className="post reply" key={r.id}>
                <AuthorLink author={person} photo />
                <div className="post-content">
                  <AuthorLink author={person} />{" "}
                  <DateLabel value={r.created_at} />
                  <p className="body">{r.body}</p>
                  <Link
                    className="text-link"
                    href={"/post/" + r.post_id + "#reply-" + r.id}
                  >
                    View conversation
                  </Link>
                </div>
              </article>
            ))}
            {!pinned && !visible.length && !data.replies.length && (
              <p className="empty">{empty[tab]}</p>
            )}
            {data.next && (
              <Link className="older" {...activityLink(query(tab, data.next))}>
                Older {labels[tab].toLowerCase()}
              </Link>
            )}
          </>
        )}
      </section>
      {editing && canEdit && (
        <ProfileEditor
          person={person}
          changed={setPerson}
          close={close}
          saved={(p) => {
            setPerson(p);
            setNotice("Profile saved.");
            close();
          }}
        />
      )}
    </>
  );
}
