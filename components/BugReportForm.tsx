"use client";
import { Form, Submit } from "./Form";
import type { Result } from "@/app/actions";

async function sendReport(_: Result, data: FormData): Promise<Result> {
  const image = data.get("image");
  if (image instanceof File && image.size > 3 * 1024 * 1024)
    return { error: "Choose an image under 3 MB." };
  const response = await fetch("/api/bug-reports", { method: "POST", body: data });
  if (response.redirected) return { error: "Sign in again to send your report." };
  return response.json();
}

export function BugReportForm() {
  return (
    <Form action={sendReport} fields={{op: "report-bug"}} className="stack panel bug-form">
      <label>Title<input name="title" required maxLength={120} /></label>
      <label>Description<textarea name="description" rows={5} required maxLength={4000}
        placeholder="What happened, and what did you expect?" /></label>
      <label>Priority<select name="priority" defaultValue="medium">
        <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
      </select></label>
      <label>Screenshot (optional)<input name="image" type="file" accept="image/png,image/jpeg,image/webp" />
        <small>PNG, JPEG or WebP, up to 3 MB.</small>
      </label>
      <Submit>Send to developers</Submit>
    </Form>
  );
}
