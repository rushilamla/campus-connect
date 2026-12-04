import { member } from "@/lib/db";
import { checkWording } from "@/lib/notice-fallback";

const privateHeaders = { "Cache-Control": "private, no-store" };
const unavailable = () => Response.json({ error: "Announcements could not be checked. Please try again." }, { status: 503, headers: privateHeaders });

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host")) {
    return new Response(null, { status: 403 });
  }
  const { db } = await member();
  const input = await request.json().catch(() => null);
  if (typeof input?.message !== "string" || !input.message.trim() || input.message.length > 2000) {
    return Response.json({ error: "Enter a forward of up to 2,000 characters." }, { status: 400 });
  }
  try {
    const endpoint = new URL("/internal/campus", process.env.CAMPUS_VERIFIER_URL || "http://127.0.0.1:8039");
    const token = process.env.CAMPUS_VERIFIER_TOKEN;
    const notices: { id: string; body: string; created_at: string }[] = [];
    let cursor = "";
    for (;;) {
      let query = db.from("posts").select("id,body,created_at")
        .eq("kind", "announcement").eq("status", "approved").order("id").limit(200);
      if (cursor) query = query.gt("id", cursor);
      const { data, error } = await query;
      if (error || !data) return unavailable();
      if (!data.length) break;
      notices.push(...data);
      cursor = data[data.length - 1].id;
    }
    const fallback = () => Response.json(checkWording(input.message, notices), { headers: privateHeaders });
    if (!token || (process.env.VERCEL && !process.env.CAMPUS_VERIFIER_URL)) return fallback();
    if (!["localhost", "127.0.0.1"].includes(endpoint.hostname) && endpoint.protocol !== "https:") return unavailable();
    const response = await fetch(endpoint, {
      method: "POST", cache: "no-store", redirect: "error",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify({ message: input.message, original_message_date: input.original_message_date || null, notices }),
      signal: AbortSignal.timeout(90000),
    }).catch(() => null);
    if (!response || response.status >= 500) return fallback();
    if (response.status === 422) return Response.json({error: "Check the message and original date."}, {status: 422});
    if (!response.ok) return unavailable();
    return Response.json(await response.json(), { headers: privateHeaders });
  } catch {
    return unavailable();
  }
}
