import { member } from "@/lib/db";
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (
    !origin ||
    URL.canParse(origin) === false ||
    new URL(origin).host !== request.headers.get("host")
  )
    return Response.json({ error: "Invalid origin" }, { status: 403 });
  const { db, profile } = await member();
  const { post, liked, viewer } = await request.json();
  if (
    typeof post !== "string" ||
    typeof liked !== "boolean" ||
    viewer !== profile.id ||
    profile.status !== "active"
  )
    return Response.json({ error: "Invalid request" }, { status: 403 });
  const table = db.from("likes");
  const { error } = liked
    ? await table.insert({ post_id: post })
    : await table.delete().eq("post_id", post).eq("user_id", profile.id);
  if (error && !(liked && error.code === "23505"))
    return Response.json({ error: "Like couldn’t be saved" }, { status: 400 });
  return Response.json({ liked });
}
