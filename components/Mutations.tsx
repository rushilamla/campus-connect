"use client";
import { createContext, useContext, useState } from "react";
import type { Post, Profile } from "@/lib/posts";
import type { Reply } from "@/lib/thread";
import type { Result } from "@/app/actions";

type Change = {
  token: string;
  op: string;
  post?: string;
  id?: string;
  published?: Post;
  reply?: Reply;
};
type Mutations = {
  changes: Change[];
  begin: (fields: Record<string, string>, data: FormData) => (result: Result) => void;
  error: string;
};
const Context = createContext<Mutations | null>(null);
export const useMutations = () => useContext(Context);

export function hiddenPost(changes: Change[], post: Pick<Post, "id" | "author_id">) {
  return changes.some(c => (c.op === "delete-post" && c.post === post.id) ||
    (c.op === "block" && c.id === post.author_id));
}

export function MutationScope({ profile, children, managesTimeline = false }: { managesTimeline?: boolean; profile: Profile; children: React.ReactNode }) {
  const parent = useMutations();
  const [changes, setChanges] = useState<Change[]>([]);
  const [error, setError] = useState("");
  if (parent) return children;
  function begin(fields: Record<string, string>, data: FormData) {
    const op = fields.kind ? "publish" : fields.op;
    if (!["publish", "comment", "delete-post", "delete-comment", "block", "moderate", "moderate-message"].includes(op))
      return () => {};
    const token = "pending-" + crypto.randomUUID();
    const content = { id: token, author_id: profile.id, author: profile,
      body: String(data.get("body") ?? "").trim(), created_at: new Date().toISOString() };
    const change: Change = { ...fields, token, op };
    if (op === "publish") change.published = { ...content, kind: fields.kind, status: "approved",
      image_path: null, image: null, comments: [{ count: 0 }], like_count: 0, liked: false };
    if (op === "comment") change.reply = content;
    setError("");
    setChanges(previous => [...previous, change]);
    return (result: Result) => {
      if (result.error && !["comment", "publish"].includes(op)) setError(result.error);
      setChanges(previous => previous.flatMap(c => {
        if (c.token !== token) return [c];
        if (result.error || op === "publish" || (managesTimeline && op === "comment") || result.returnToFeed) return [];
        return [{ ...c, reply: result.reply }];
      }));
    };
  }
  return <Context.Provider value={{ changes, begin, error }}>{children}</Context.Provider>;
}

export function ModerationCase({ op, id, children }: { op: string; id: string; children: React.ReactNode }) {
  const state = useMutations();
  return state?.changes.some(c => c.op === op && c.id === id) ? null : <article className="panel case">{children}</article>;
}

export function MutationError() {
  const message = useMutations()?.error;
  return message ? <p className="error panel" role="alert">{message}</p> : null;
}
