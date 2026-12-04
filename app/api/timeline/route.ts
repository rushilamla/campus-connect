import { member } from "@/lib/db";
import { readPosts } from "@/lib/posts";
import { readThread } from "@/lib/thread";
import { readTrending } from "@/lib/trending";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const { db, profile } = await member();
  const q = new URL(request.url).searchParams;
  const headers = { "Cache-Control": "private, no-store" };
  if (q.get("viewer") !== profile.id)
    return Response.json(
      { error: "Session changed" },
      { status: 409, headers },
    );
  const id = q.get("post");
  if (id) {
    const thread = await readThread(db, profile.id, id);
    return Response.json(thread, { status: thread ? 200 : 404, headers });
  }
  if (q.get("tab") === "trending") {
    const data = await readTrending(db, q.get("topic") || undefined, q.get("cursor") || undefined);
    return Response.json(data, { status: data ? 200 : 503, headers });
  }
  const rows = await readPosts(
    db,
    profile.id,
    q.get("tab") === "announcements" ? "announcement" : "campus",
    q.get("cursor") ?? undefined,
  );
  return Response.json({ rows }, { headers });
}
