"use server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import type { Reply } from "@/lib/thread";
import { redirect } from "next/navigation";
import { database, member } from "@/lib/db";
import { configured } from "@/lib/config";

import type { Post } from "@/lib/posts";

export type Result = { checking?: string; queued?: boolean; error?: string; message?: string; email?: string; returnToFeed?: boolean; reply?: Reply; published?: Post };
const field = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export async function requestCode(_: Result, f: FormData): Promise<Result> {
  if (!configured)
    return { error: "College sign-in is awaiting campus setup." };
  const email = field(f, "email").toLowerCase();
  const db = await database();
  const { error } = await db.auth.signInWithOtp({ email });
  if (error)
    return {
      error:
        error.status === 429
          ? "Please wait before requesting another code."
          : "Could not send a code. Check that you used your college email and try again.",
    };
  return { email, message: "Check your college inbox for your sign-in code." };
}
export async function logout() {
  const db = await database();
  const { error } = await db.auth.signOut({ scope: "local" });
  if (error) throw new Error("Sign-out failed. Please try again.");
  redirect("/login");
}
export async function claim(_: Result, f: FormData): Promise<Result> {
  const { db } = await member(false);
  const { error } = await db.rpc("claim_handle", {
    chosen: field(f, "handle"),
  });
  if (error)
    return {
      error:
        error.code === "23505"
          ? "That handle is taken. Try another."
          : "Choose an available handle with 3–20 letters, numbers, or underscores.",
    };
  redirect("/");
}
export async function publish(_: Result, f: FormData): Promise<Result> {
  return enqueue(f, field(f, "kind"), null);
}
async function enqueue(f: FormData, kind: string, parent: string | null): Promise<Result> {
  const { db } = await member();
  const { error } = await db.rpc("submit_post_check", {
    item: field(f, "submission_id"), channel: kind, content: field(f, "body"),
    parent, attachment: field(f, "image_path") || null,
    previous_version: Number(field(f, "previous_version")) || null,
  });
  return error ? { error: "Could not submit. Check your access and attachment, then try again." }
    : { checking: field(f, "submission_id") };
}
export async function interact(_: Result, f: FormData): Promise<Result> {
  const { db } = await member();
  const op = field(f, "op"),
    post = field(f, "post"),
    id = field(f, "id");
  let error;
  switch (op) {
    case "comment":
      return enqueue(f, "reply", post);
    case "delete-comment":
      ({ error } = await db.from("comments").delete().eq("post_id", post).eq("id", id).select("id").single());
      break;
    case "delete-post": {
      const { data, error: removeError } = await db
        .from("posts")
        .delete()
        .eq("id", post)
        .select("image_path")
        .maybeSingle();
      if (removeError || !data) return { error: "Could not delete this post." };
      if (data.image_path && !data.image_path.includes("/q-")) after(async () => {
        const cleanup = await db.storage
          .from("post-images")
          .remove([data.image_path]);
        if (cleanup.error)
          console.error("Image cleanup failed", data.image_path);
      });
      return {};
    }
    case "block":
      ({ error } = await db.from("blocks").insert({ blocked_id: id }));
      if (!error || error.code === "23505") {
        return {};
      }
      break;
    case "report-post":
    case "report-comment":
      ({ error } = await db.from("reports").insert({
        [op === "report-post" ? "post_id" : "comment_id"]: id,
        reason: field(f, "reason"),
      }));
      break;
    case "moderate-message":
      ({ error } = await db.rpc("dm_moderate", {item:id,decision:field(f,"decision")}));
      break;
    case "moderate":
      ({ error } = await db.rpc("moderate_report", {
        report: id,
        decision: field(f, "decision"),
      }));
      break;
    default:
      return { error: "Unknown action." };
  }
  if (error)
    return {
      error:
        "This action could not be completed. Refresh and check your access.",
    };
  if (op === "moderate" || op === "moderate-message")
    revalidatePath("/moderation");

  return {
    message: op.startsWith("report-")
      ? "Report sent for review."
      : undefined,
  };
}
