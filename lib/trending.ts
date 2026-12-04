import type { member } from "./db";
import { olderThan } from "./posts";

type Trend = { keyword: string; post_count: number; reply_count: number };
type Match = { post_id: string; post_body: string; handle: string; latest_at: string; reply_preview: string | null };
export type TrendData = { trends: Trend[] } | { threads: Match[] };

export async function readTrending(db: Awaited<ReturnType<typeof member>>["db"], topic?: string, cursor?: string): Promise<TrendData | null> {
  if (!topic) {
    const { data, error } = await db.rpc("campus_trends");
    return error ? null : { trends: data ?? [] };
  }
  if (topic.length > 128 || (cursor && !olderThan(cursor))) return { threads: [] };
  const [before_time, before_id] = cursor?.split("~") ?? [null, null];
  const { data, error } = await db.rpc("campus_trend_threads", { topic: topic.toLowerCase(), before_time, before_id });
  return error ? null : { threads: data ?? [] };
}
