import Link from "next/link";

export function FeedTabs({ active }: { active: "campus" | "announcements" | "trending" }) {
  return (
    <nav className="tabs" aria-label="Feeds">
      <Link href="/" aria-current={active === "campus" ? "page" : undefined}>Campus</Link>
      <Link href="/?tab=announcements" aria-current={active === "announcements" ? "page" : undefined}>Announcements</Link>
      <Link href="/?tab=trending" prefetch={false} aria-current={active === "trending" ? "page" : undefined}>Trending</Link>
    </nav>
  );
}
