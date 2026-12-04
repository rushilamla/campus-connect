"use client";
import { LikeScope } from "./LikeButton";
import { useDmCounts } from "./DmEvents";
import { createContext, startTransition, useContext, useEffect, useOptimistic, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { isMessagesPath } from "@/lib/campus-navigation";
import { NoticeVerifier } from "./NoticeVerifier";
import { BugReportForm } from "./BugReportForm";
import { Settings } from "./Settings";
import { Messages } from "./Messages";
import { InboxCache } from "./inbox-cache";
import { TimelineSkeleton } from "./TimelineSkeleton";
import Link from "next/link";
import { logout } from "@/app/actions";
import { Brand } from "./Brand";
import { Icon } from "./Icon";
import type { Profile } from "@/lib/posts";

import { AuthorLink, PageTitle } from "./Community";

const AsideTarget = createContext<HTMLElement | null>(null);
export function CampusAside({ children }: { children: React.ReactNode }) {
  const target = useContext(AsideTarget);
  return target && createPortal(children, target);
}

export function CampusShell({ profile, children }: { profile: Profile; children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const current = pathname + (search ? "?" + search : "");
  const [destination, setDestination] = useOptimistic(current);
  const [asideTarget, setAsideTarget] = useState<HTMLElement | null>(null);
  const page = new URL(destination, "http://campus.local");
  const path = page.pathname;
  const tab = page.searchParams.get("tab");
  const ownProfile = "/profile/" + profile.handle;
  const [inbox] = useState(() => new InboxCache());
  useEffect(() => {
    const warmInbox = () => { void inbox.read().catch(() => {}); };
    warmInbox();
    function changed() {
      inbox.invalidate();
      warmInbox();
    }
    window.addEventListener("dm-update", changed, true);
    return () => window.removeEventListener("dm-update", changed, true);
  }, [inbox]);
  useEffect(() => {
    // Warm destinations even when their navigation links are hidden on mobile.
    for (const href of ["/", "/?tab=announcements", "/?tab=trending", "/settings", ownProfile])
      router.prefetch(href);
  }, [router, ownProfile]);
  const section = path === "/" ? tab || "campus" : path === ownProfile ? "profile" :
    path.startsWith("/profile/") ? "member" :
    path.startsWith("/post/") ? "campus" : path.split("/")[1];
  function navigation(href: string) {
    return {
      href, prefetch: true,
      onNavigate(event: { preventDefault(): void }) {
        event.preventDefault();
        if (href === ownProfile && location.pathname === ownProfile) {
          if (location.search) history.pushState(null, "", href);
          window.dispatchEvent(new Event("campus-profile-navigation"));
          return;
        }
        startTransition(() => {
          setDestination(href);
          router.push(href);
        });
      },
    };
  }
  useEffect(() => {
    const openMenus = () => document.querySelectorAll<HTMLDetailsElement>("details.more[open]");
    function dismiss(event: Event) {
      const target = event.target;
      if (target instanceof Node) {
        for (const menu of openMenus()) {
          if (!menu.contains(target)) menu.open = false;
        }
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      for (const menu of openMenus()) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  const counts = useDmCounts(profile.id);
  const badge = counts.unread ? <b className="dm-badge" aria-label={counts.unread+" unread messages"}>{counts.unread}</b> : null;
  const moderator = profile.role === "moderator" && profile.status === "active";
  const postLink =
    section === "announcements" && profile.role === "announcer"
      ? "/?tab=announcements#new-post"
      : "/#new-post";
  return (
    <AsideTarget.Provider value={asideTarget}><LikeScope viewer={profile.id}>
      <div className={"shell"+(section==="messages"?" dm-shell":"")}>
        <a className="skip" href="#content">
          Skip to content
        </a>
        <aside className="sidebar">
          <Brand />
          <nav className="rail-nav" aria-label="Main navigation">
            <Link
              {...navigation("/")}
              aria-current={section === "campus" ? "page" : undefined}
            >
              <Icon name="home" />
              Campus feed
            </Link>
            <Link
              {...navigation("/?tab=announcements")}
              aria-current={section === "announcements" ? "page" : undefined}
            >
              <Icon name="notice" />
              Announcements
            </Link>
            <Link {...navigation("/fact-check")} aria-current={section === "fact-check" ? "page" : undefined}>
              <Icon name="factCheck" />
              Fact Check
            </Link>
            <Link {...navigation(ownProfile)} aria-current={section === "profile" ? "page" : undefined}><Icon name="profile" />Profile</Link>
            <Link {...navigation("/messages")} aria-current={section==="messages"?"page":undefined}><Icon name="mail"/>Messages {badge}</Link>
            <Link {...navigation("/settings")} aria-current={section === "settings" ? "page" : undefined}><Icon name="settings" />Settings</Link>
            <Link {...navigation("/report-bug")} aria-current={section === "report-bug" ? "page" : undefined}><Icon name="bug" />Report a bug</Link>
            <Link {...navigation("/?tab=trending")} aria-current={section === "trending" ? "page" : undefined}>
              <Icon name="trend" />
              Trending
            </Link>
            {moderator && (
              <Link
                href="/moderation"
                aria-current={section === "moderation" ? "page" : undefined}
              >
                <Icon name="shield" />
                Moderation
              </Link>
            )}
            {profile.status === "active" && (
              <Link className="primary rail-post" href={postLink}>
                <Icon name="compose" size={18} />
                Post
              </Link>
            )}
          </nav>
          <div className="account">
            <AuthorLink author={profile} photo />
            <div>
              <AuthorLink author={profile} />
              <small>{profile.role}</small>
            </div>
            <form action={logout}>
              <button
                className="icon-button"
                aria-label="Sign out"
                title="Sign out"
              >
                <Icon name="logOut" size={18} />
              </button>
            </form>
          </div>
        </aside>
        <main id="content" className="timeline">
          <header className="mobile-head">
            <Brand />
            <div>
              <Link {...navigation("/fact-check")} className="icon-button" aria-label="Fact Check" title="Fact Check" aria-current={section === "fact-check" ? "page" : undefined}><Icon name="factCheck" /></Link>
              <Link {...navigation(ownProfile)} className="icon-button" aria-current={section === "profile" ? "page" : undefined} aria-label="My profile"><Icon name="profile" /></Link>
              <Link {...navigation("/report-bug")} className="icon-button" aria-current={section === "report-bug" ? "page" : undefined} aria-label="Report a bug"><Icon name="bug" /></Link>
              <Link {...navigation("/messages")} className="icon-button" aria-current={section === "messages" ? "page" : undefined} aria-label={"Messages, " + counts.unread + " unread"}><Icon name="mail"/>{badge}</Link>
              <Link {...navigation("/settings")} className="icon-button" aria-label="Settings" aria-current={section === "settings" ? "page" : undefined}><Icon name="settings" /></Link>
              {moderator && (
                <Link
                  className="icon-button"
                  aria-label="Moderation"
                  href="/moderation"
                >
                  <Icon name="shield" />
                </Link>
              )}
              <form action={logout}>
                <button className="icon-button" aria-label="Sign out">
                  <Icon name="logOut" />
                </button>
              </form>
            </div>
          </header>
          {path === "/fact-check" ? <><PageTitle back>Fact Check</PageTitle><NoticeVerifier /></> :
            path === "/report-bug" ? <><PageTitle back>Report a bug</PageTitle><BugReportForm /></> :
            path === "/settings" ? <Settings appearance={tab === "appearance"} navigate={href => {
              if (location.pathname === "/settings") {
                if (location.pathname + location.search !== href) history.pushState(null, "", href);
              } else {
                startTransition(() => { setDestination(href); router.push(href); });
              }
            }} /> :
            isMessagesPath(path) ? <Messages inbox={inbox} viewer={profile.id} suspended={profile.status !== "active"}
              chat={path.split("/")[2]} to={page.searchParams.get("to") ?? undefined} /> :
            destination !== current && !(path === pathname && path.startsWith("/profile/"))
              ? <CampusLoading path={path} tab={tab} /> : children}
        </main>
        <aside className="context" ref={setAsideTarget} />
      </div>
    </LikeScope></AsideTarget.Provider>
  );
}
export function CampusLoading({ path, tab }: { path: string; tab: string | null }) {
  const title = path.startsWith("/profile/") ? "@" + path.slice(9) :
    path.startsWith("/post/") ? "Post" : tab === "trending" ? "Trending on campus" :
    tab === "announcements" ? "Announcements" : "Campus feed";
  return <><PageTitle back={path !== "/"}>{title}</PageTitle><TimelineSkeleton /></>;
}

export function CampusRouteLoading() {
  const path = usePathname();
  const tab = useSearchParams().get("tab");
  return <CampusLoading path={path} tab={tab} />;
}

