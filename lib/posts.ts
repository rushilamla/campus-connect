import { member } from "./db";
type DB = Awaited<ReturnType<typeof member>>["db"];
export type Profile = {
  id: string;
  handle: string;
  display_name: string | null;
  avatar_path: string | null;
  role: string;
  status: string;
};
export type Post = {
  id: string;
  author_id: string;
  kind: string;
  body: string;
  status: string;
  created_at: string;
  image_path: string | null;
  author: Pick<Profile, "handle" | "role" | "display_name" | "avatar_path">;
  like_count: number;
  comments: { count: number }[];
  liked: boolean;
  image: string | null;
};
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
// Reuse still-valid private image URLs only after the viewer's post query succeeds.
const imageUrls = new Map<string, {url: string; until: number}>();
export function cursorOf(p: Pick<Post, "id" | "created_at">) {
  return p.created_at + "~" + p.id;
}
export function olderThan(cursor: string) {
  const [time, id, extra] = cursor.split("~");
  if (extra !== undefined || !uuid.test(id) ||
      !/^\d{4}-\d\d-\d\dT[\d:.]+(?:Z|[+-]\d\d:\d\d)$/.test(time) ||
      !Number.isFinite(Date.parse(time))) return null;
  return "created_at.lt." + time + ",and(created_at.eq." + time + ",id.lt." + id + ")";
}
export async function readPosts(
  db: DB,
  viewer: string,
  kind: string,
  cursor?: string,
  id?: string,
  activity?: { author: string; tab: "posts" | "likes" | "media"; exclude?: string | null },
) {
  const { hasProfileFields } = await member();
  const authorFields = hasProfileFields ? "handle,role,display_name,avatar_path" : "handle,role";
  const likes = hasProfileFields ? "like_count" : "likes(count)";
  const projection = `id,author_id,kind,body,status,created_at,image_path,author:profiles!posts_author_id_fkey(${authorFields}),${likes},comments(count)`;
  let query = db
    .from("posts")
    .select(activity?.tab === "likes" ? projection + ",reaction:likes!inner(user_id)" : projection)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(id ? 1 : 11);
  if (id) {
    if (!uuid.test(id)) return [];
    query = query.eq("id", id);
  } else if (activity?.tab === "likes") {
    if (activity.author !== viewer) return [];
    query = query.eq("reaction.user_id", viewer);
  } else if (activity) {
    query = query.eq("author_id", activity.author);
    if (activity.exclude) query = query.neq("id", activity.exclude);
    if (activity.tab === "media") query = query.not("image_path", "is", null);
  } else query = query.eq("kind", kind);
  if (cursor) {
    const filter = olderThan(cursor);
    if (!filter) return [];
    query = query.or(filter);
  }
  const { data, error } = await query;
  if (error) throw new Error("Could not load posts.");
  const rows = data as unknown as (Omit<Post, "liked" | "image"> & { likes?: { count: number }[] })[];
  if (!rows.length) return [];
  const likesQuery = db
    .from("likes")
    .select("post_id")
    .eq("user_id", viewer)
    .in(
      "post_id",
      rows.map((p) => p.id),
    );
  const paths = [...new Set(rows.flatMap((p) => (p.image_path ? [p.image_path] : [])))];
  const signed = new Map<string, string>();
  const now = Date.now();
  const missing = paths.filter(path => {
    const cached = imageUrls.get(viewer + "/" + path);
    if (!cached || cached.until <= now) return true;
    signed.set(path, cached.url);
    return false;
  });
  const [likeResult, imageResult] = await Promise.all([
    likesQuery,
    missing.length
      ? db.storage.from("post-images").createSignedUrls(missing, 300)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const { data: mine, error: likeError } = likeResult;
  const { data: urls, error: imageError } = imageResult;
  if (likeError) throw new Error("Could not load likes.");
  const liked = new Set(mine.map((l) => l.post_id));
  if (imageError) throw new Error("Images could not be loaded.");
  for (const entry of urls ?? []) {
    if (!entry.path || !entry.signedUrl) continue;
    signed.set(entry.path, entry.signedUrl);
    if (imageUrls.size >= 1024) imageUrls.delete(imageUrls.keys().next().value!);
    imageUrls.set(viewer + "/" + entry.path, {url: entry.signedUrl, until: now + 240_000});
  }
  return rows.map((p) => ({
    ...p,
    author: { ...p.author, display_name: p.author.display_name ?? null, avatar_path: p.author.avatar_path ?? null },
    like_count: p.like_count ?? p.likes?.[0]?.count ?? 0,
    liked: liked.has(p.id),
    image: p.image_path ? (signed.get(p.image_path) ?? null) : null,
  }));
}

