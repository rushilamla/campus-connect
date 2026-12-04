import { member } from "@/lib/db";
export async function GET(request: Request) {
  const { db } = await member();
  const path = new URL(request.url).searchParams.get("path") ?? "";
  if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(path))
    return new Response(null, { status: 404 });
  const { data, error } = await db.storage.from("profile-images").download(path);
  if (error || !data) return new Response(null, { status: 404 });
  return new Response(data, { headers: {
    "Content-Type": data.type, "Cache-Control": "private, max-age=300", "Vary": "Cookie", "X-Content-Type-Options": "nosniff",
  } });
}
