import { member } from "@/lib/db";
import { readPosts } from "@/lib/posts";
import { Feed } from "@/components/Feed";
import { readTrending } from "@/lib/trending";
import type { Tab } from "@/components/feed-state";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; cursor?: string; topic?: string }>;
}) {
  const { db, profile } = await member();
  const q = await searchParams;
  const tab = q.tab === "trending" || q.tab === "announcements" ? q.tab : "campus";
  const cursor = typeof q.cursor === "string" ? q.cursor : undefined;
  const topic = typeof q.topic === "string" ? q.topic.toLowerCase() : undefined;
  async function read(section: Tab, cursor?: string, topic?: string) {
    return section === "trending" ? readTrending(db, topic, cursor)
      : { rows: await readPosts(db, profile.id, section === "campus" ? "campus" : "announcement", cursor) };
  }
  const data = read(tab, cursor, topic);
  const preload = (["campus", "announcements", "trending"] as const)
    .filter(section => section !== tab || cursor || topic)
    .map(section => ({ section, data: read(section).catch(() => null) }));
  return (
    <Feed
      key={profile.id}
      profile={profile}
      initialTab={tab}
      initialCursor={cursor}
      initialTopic={topic}
      initialData={await data}
      preload={preload}
    />
  );
}
