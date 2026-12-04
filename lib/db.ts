import { createServerClient } from "@supabase/ssr";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { url, key, configured } from "./config";

export async function database() {
  if (!configured)
    throw new Error("College sign-in needs a Supabase connection.");
  const jar = await cookies();
  return createServerClient(url!, key!, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(items) {
        try {
          for (const { name, value, options } of items)
            jar.set(name, value, options);
        } catch {
          // Server components read cookies. The proxy persists refreshed sessions.
        }
      },
    },
  });
}
export const member = cache(async function member(requireHandle = true) {
  if (!configured) redirect("/login");
  const db = await database();
  const { data } = await db.auth.getClaims();
  const viewer = data?.claims.sub;
  if (!viewer) redirect("/login");
  const extended = await db
    .from("profiles")
    .select("id,handle,role,status,display_name,avatar_path")
    .eq("id", viewer)
    .single();
  const hasProfileFields = extended.error?.code !== "42703";
  const { data: row, error } = hasProfileFields ? extended : await db.from("profiles")
    .select("id,handle,role,status").eq("id", viewer).single();
  if (error || !row)
    throw new Error("Your campus profile could not be loaded.");
  const profile = { ...row, display_name: extended.data?.display_name ?? null, avatar_path: extended.data?.avatar_path ?? null };
  if (requireHandle && !profile.handle) redirect("/onboarding");
  return { db, profile, hasProfileFields };
});
