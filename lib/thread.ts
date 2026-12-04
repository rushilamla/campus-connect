import { member } from "./db";
import { readPosts, type Profile } from "./posts";
export type Reply = {
  id: string;
  body: string;
  author_id: string;
  created_at: string;
  author: Pick<Profile, "handle" | "display_name" | "avatar_path">;
};
export async function readThread(
  db: Awaited<ReturnType<typeof member>>["db"],
  viewer: string,
  id: string,
) {
  const { hasProfileFields } = await member();
  const [posts, replies] = await Promise.all([
    readPosts(db, viewer, "", undefined, id),
    db
      .from("comments")
      .select(
        hasProfileFields
          ? "id,body,author_id,created_at,author:profiles!comments_author_id_fkey(handle,display_name,avatar_path)"
          : "id,body,author_id,created_at,author:profiles!comments_author_id_fkey(handle)",
      )
      .eq("post_id", id)
      .order("created_at")
      .order("id"),
  ]);
  if (!posts.length) return null;
  if (replies.error) throw new Error("Replies couldn’t load.");
  return { post: posts[0], replies: replies.data as unknown as Reply[] };
}
