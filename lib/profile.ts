import { member } from "./db";
import { cursorOf, olderThan, readPosts, type Post } from "./posts";

export type Person = {
  id: string;
  handle: string;
  display_name: string | null;
  bio: string | null;
  avatar_path: string | null;
  cover_path: string | null;
  location: string | null;
  website: string | null;
  created_at: string;
  profile_revision: string;
  pinned_post_id: string | null;
};
export type Tab = "posts" | "replies" | "media" | "likes";
export type Activity = {
  posts: Post[];
  replies: { id: string; body: string; post_id: string; created_at: string }[];
  pinned: Post | null;
  next: string | null;
};
export async function findPerson(handle: string) {
  if (!/^[a-z0-9_]{3,20}$/i.test(handle)) return null;
  const { db } = await member();
  const { data, error } = await db
    .from("profiles")
    .select(
      "id,handle,display_name,bio,avatar_path,cover_path,location,website,created_at,profile_revision,pinned_post_id",
    )
    .ilike("handle", handle.replaceAll("_", "\\_"))
    .maybeSingle();
  if (error) throw new Error("Could not load profile.");
  return data as Person | null;
}
export function validActivity(
  person: Person,
  viewer: string,
  tab: string,
  cursor?: string,
): tab is Tab {
  return (
    (["posts", "replies", "media"].includes(tab) ||
      (tab === "likes" && viewer === person.id)) &&
    (!cursor || !!olderThan(cursor))
  );
}
export async function readActivity(
  person: Person,
  tab: Tab,
  cursor?: string,
): Promise<Activity> {
  const { db, profile } = await member();
  if (!validActivity(person, profile.id, tab, cursor))
    throw new Error("Unavailable activity.");
  if (tab === "replies") {
    let query = db
      .from("comments")
      .select("id,body,post_id,created_at,posts!inner(id)")
      .eq("author_id", person.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(11);
    if (cursor) query = query.or(olderThan(cursor)!);
    const { data, error } = await query;
    if (error) throw new Error("Could not load replies.");
    return {
      posts: [],
      replies: data.slice(0, 10),
      pinned: null,
      next: data.length > 10 ? cursorOf(data[9]) : null,
    };
  }
  const pin = tab === "posts" ? person.pinned_post_id : null;
  const [rows, pins] = await Promise.all([
    readPosts(db, profile.id, "", cursor, undefined, {
      author: person.id,
      tab,
      exclude: pin,
    }),
    pin && !cursor
      ? readPosts(db, profile.id, "", undefined, pin)
      : Promise.resolve([]),
  ]);
  return {
    posts: rows.slice(0, 10),
    replies: [],
    pinned:
      pins.find((p) => p.status === "approved" && p.author_id === person.id) ??
      null,
    next: rows.length > 10 ? cursorOf(rows[9]) : null,
  };
}
