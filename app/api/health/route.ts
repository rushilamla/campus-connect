import { configured } from "@/lib/config";
import { database } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() {
  let connected = false;
  if (configured) {
    try {
      const db = await database();
      const { data } = await db.rpc("connection_check");
      connected = data === true;
    } catch {}
  }
  return Response.json(
    { connected },
    { status: connected ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
