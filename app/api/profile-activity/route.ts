import { member } from "@/lib/db";
import { findPerson, readActivity, validActivity } from "@/lib/profile";
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const { profile } = await member();
  const person = await findPerson(params.get("handle") ?? "");
  const tab = params.get("tab") ?? "posts",
    cursor = params.get("cursor") || undefined;
  if (
    !person ||
    !validActivity(person, profile.id, tab, cursor) ||
    params.get("viewer") !== profile.id
  )
    return new Response(null, { status: 404 });
  return Response.json(await readActivity(person, tab, cursor), {
    headers: { "Cache-Control": "private, no-store" },
  });
}
