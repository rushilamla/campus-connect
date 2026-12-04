"use client";

import { createBrowserClient } from "@supabase/ssr";
import { useEffect, useState } from "react";
import { url, key } from "@/lib/config";

export const dmClient = () => createBrowserClient(url!, key!);
export const dmChanged = () => window.dispatchEvent(new Event("dm-update"));

export function useDmCounts(viewer: string) {
  const [counts, setCounts] = useState({ unread: 0, requests: 0 });
  useEffect(() => {
    const db = dmClient();
    let alive = true;
    let version = 0;
    async function countsOnly() {
      const current = ++version;
      const { data } = await db.rpc("dm_counts");
      if (alive && current === version && data) setCounts(data);
    }
    const channel = db
      .channel("dm-" + viewer + "-" + crypto.randomUUID())
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "dm_updates",
          filter: "member=eq." + viewer,
        },
        dmChanged,
      );
    void db.auth.getSession().then(async ({ data }) => {
      if (!alive || data.session?.user.id !== viewer) return;
      await db.realtime.setAuth(data.session.access_token);
      if (alive) channel.subscribe((status) => {
        if (status === "SUBSCRIBED" && alive) dmChanged();
      });
    });
    const auth = db.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session && session.user.id !== viewer)) {
        try {
          sessionStorage.removeItem("dm-list-position:" + viewer);
        } catch {}
        location.replace("/");
      }
    });
    function refresh() {
      if (!document.hidden) dmChanged();
    }
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener("dm-update", countsOnly);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    void countsOnly();
    return () => {
      alive = false;
      clearInterval(timer);
      auth.data.subscription.unsubscribe();
      void db.removeChannel(channel);
      window.removeEventListener("dm-update", countsOnly);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [viewer]);
  return counts;
}
