"use server";

import { member } from "@/lib/db";

type DraftResult = { text: string } | { error: string };

export async function draftPost(form: FormData): Promise<DraftResult> {
  const { profile } = await member();
  const kind = form.get("kind");
  if (profile.status !== "active" || (kind !== "campus" &&
      !(kind === "announcement" && profile.role === "announcer"))) {
    return { error: "Your account cannot draft a post here." };
  }

  const read = (key: string) => {
    const value = form.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const idea = read("idea"), tone = read("tone"), language = read("language");
  const draft = read("draft"), instruction = read("instruction");
  if (!idea || idea.length > 3000 || !tone || tone.length > 100 ||
      !["Match my idea", "English", "Hindi", "Hinglish"].includes(language) ||
      draft.length > 500 || instruction.length > 500 || (!!draft !== !!instruction)) {
    return { error: "Check your idea, tone, and refinement and try again." };
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) return { error: "AI drafting is awaiting campus setup. You can still write and post." };
  const system = "Write one ready-to-publish campus post in the requested tone and language. " +
    "Apply the selected output language even when refining a draft in another language. " +
    "For Hindi, write Hindi sentences in Devanagari. For English, write in English. " +
    "For Hinglish, mix Hindi and English in Roman script. For Match my idea, preserve the idea's language, script and mix. " +
    "Understand informal and transliterated input. " +
    "Keep supplied facts, names, dates and places. Never invent details. When refining, edit the latest draft, " +
    "respecting manual changes over the original idea. Return only the post in plain text, within 500 UTF-16 code units.";
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: JSON.stringify({ kind, idea, tone, language, draft, instruction }) }] }],
      }),
    });
    if (response.status === 429) return { error: "AI drafting has reached its usage limit. Try again later." };
    if (!response.ok) throw new Error("Provider unavailable");
    const candidate = (await response.json()).candidates?.[0];
    const parts: { text?: string; thought?: boolean }[] = candidate?.content?.parts ?? [];
    const text = parts.filter(part => !part.thought).map(part => part.text ?? "").join("").trim();
    if (candidate?.finishReason !== "STOP" || !text || text.length > 500)
      return { error: "Couldn’t produce a complete post within 500 characters. Try a shorter idea or another phrasing." };
    return { text };
  } catch {
    return { error: "Couldn’t reach Google for a draft. Please try again." };
  }
}
