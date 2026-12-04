import { createBrowserClient } from "@supabase/ssr";
import { key, url } from "./config";
import type { Result } from "@/app/actions";

export async function postDecision(item: string, textDeadline?: number): Promise<{result: Result; version?: number; background?: boolean}> {
  const db = createBrowserClient(url!, key!);
  const start = performance.now();
  for (;;) {
    const remaining = textDeadline === undefined ? Infinity : textDeadline - performance.now();
    const background = {result: {queued: true, message: "Submitted privately. The check is still running."}, background: true};
    if (remaining <= 0) return background;
    const stop = performance.now() - start >= 15000;
    const request = db.rpc("post_check_status", {item, stop_check: textDeadline === undefined && stop});
    const signal = Number.isFinite(remaining) ? AbortSignal.timeout(Math.ceil(remaining)) : undefined;
    if (signal) request.abortSignal(signal);
    const {data, error} = await request.single<{
      status: string; explanation: string; version: number;
    }>();
    if (signal?.aborted) return background;
    if (error || !data) return {result:{error:"Couldn’t retrieve the decision. Check My submissions or retry.", queued:true}};
    if (data.status === "published") return {result:{message:"Published."}};
    if (data.status === "rejected") return {result:{error:data.explanation}, version:data.version};
    if (data.status === "review") return {result:{message:"Awaiting pilot review.", queued:true}};
    if (data.status !== "checking" || stop) return {result:{error:"This submission is no longer being checked."}};
    await new Promise(resolve => setTimeout(resolve, Math.min(remaining, performance.now()-start < 1500 ? 220 : 650)));
  }
}
