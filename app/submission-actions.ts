"use server";

import { revalidatePath } from "next/cache";
import { member } from "@/lib/db";
import type { Result } from "./actions";

export async function changeSubmission(_: Result, form: FormData): Promise<Result> {
  const { db } = await member();
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const shared = { item: value("item"), expected_revision: Number(value("revision")) };
  const action = value("operation");
  const clarification = value("outcome") === "review";
  const { error } = action === "review"
    ? await db.rpc("review_submission", { ...shared, outcome: value("outcome"),
        explanation: clarification ? "Clarification requested. " + value("reason") : value("reason"),
        ordinary: form.has("ordinary") })
    : await db.rpc("manage_submission", { ...shared, operation: action, content: value("body") });
  if (error) return { error: "Decision could not be saved. Refresh and check the submission status." };
  revalidatePath("/submissions");
  revalidatePath("/moderation");
  return { message: "Submission updated." };
}
