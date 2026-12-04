import type { ChatRow } from "@/lib/dm-types";
import { dmClient } from "./DmEvents";

// One instance per signed-in campus layout. Only the first inbox page is shared.
export class InboxCache {
  rows: ChatRow[] | null = null;
  private updated = 0;
  private pending?: Promise<ChatRow[]>;

  invalidate() {
    this.updated = 0;
    this.pending = undefined;
    this.rows = null;
  }

  read(): Promise<ChatRow[]> {
    if (this.rows && Date.now() - this.updated < 30_000) return Promise.resolve(this.rows);
    if (this.pending) return this.pending;
    const request = Promise.resolve(dmClient().rpc("dm_inbox", {
      folder: "inbox", before_time: null, before_id: null,
    })).then(({ data, error }) => {
      if (error) throw error;
      const rows = data as ChatRow[];
      if (this.pending === request) {
        this.rows = rows;
        this.updated = Date.now();
      }
      return rows;
    }).finally(() => {
      if (this.pending === request) this.pending = undefined;
    });
    this.pending = request;
    return request;
  }
}
