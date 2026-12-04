"use client";

import { useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { draftPost } from "@/app/draft";
import { Submit, useFormPending } from "./Form";
import { ImagePicker } from "./ImagePicker";
import { VoiceButton } from "./VoiceButton";

export function PostEditor({ kind }: { kind: string }) {
  const body = useRef<HTMLTextAreaElement>(null);
  const idea = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [generated, setGenerated] = useState(false);
  const [tone, setTone] = useState("");
  const [custom, setCustom] = useState("");
  const [language, setLanguage] = useState("Match my idea");
  const [voiceLanguage, setVoiceLanguage] = useState("");
  const [instruction, setInstruction] = useState("");
  const [message, setMessage] = useState("");
  const [busy, startDraft] = useTransition();
  const publishing = useFormPending();
  const initialized = useRef(false);

  function toggleAI() {
    if (!initialized.current && idea.current) {
      idea.current.value = body.current?.value ?? "";
      initialized.current = true;
    }
    setMessage("");
    setOpen(!open);
  }

  function generate(refine: boolean) {
    const editor = body.current;
    const raw = idea.current?.value.trim();
    const selectedTone = (tone === "Custom" ? custom : tone).trim();
    if (!editor || busy || publishing) return;
    if (!raw) {
      idea.current?.focus();
      return setMessage("Describe your idea first.");
    }
    if (!selectedTone) return setMessage("Choose a tone or describe your own.");
    if (refine && (!editor.value.trim() || !instruction.trim()))
      return setMessage("Add a draft and say what you’d like to change.");
    const data = new FormData();
    for (const [key, value] of Object.entries({
      kind, idea: raw, tone: selectedTone, language,
      draft: refine ? editor.value : "", instruction: refine ? instruction : "",
    })) data.set(key, value);
    setMessage("");
    startDraft(async () => {
      try {
        const result = await draftPost(data);
        if ("error" in result) return setMessage(result.error);
        editor.value = result.text;
        setGenerated(true);
        setInstruction("");
        setMessage("Draft ready. Edit it above or press Post.");
      } catch (error) {
        unstable_rethrow(error);
        setMessage("Couldn’t generate a draft. Please try again.");
      }
    });
  }

  return <fieldset className="compose-content editor-fields" disabled={busy || publishing}>
    <label className="sr-only" htmlFor="new-post">{kind === "campus" ? "New campus post" : "New announcement"}</label>
    <textarea ref={body} id="new-post" name="body" rows={generated ? 4 : 1} maxLength={500}
      required placeholder={kind === "campus" ? "What’s happening on campus?" : "Write an announcement…"} />
    <div className="compose-actions">
      <ImagePicker />
      <VoiceButton target={body} language={voiceLanguage} notify={setMessage} />
      <select className="voice-language" aria-label="Voice typing language" title="Voice typing language"
        value={voiceLanguage} onChange={event => setVoiceLanguage(event.target.value)}>
        <option value="">Auto</option>
        <option value="en-IN">EN (India)</option><option value="hi-IN">हिन्दी (भारत)</option>
      </select>
      <button type="button" className="quiet" aria-expanded={open} aria-controls="draft-options" onClick={toggleAI}>AI mode</button>
      <Submit>Post</Submit>
    </div>
    <div hidden={!open} id="draft-options" className="draft-options" onKeyDown={event => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
        event.preventDefault();
        if (event.target.id === "draft-refinement") generate(true);
      }
    }}>
      <label htmlFor="draft-idea">Your idea</label>
      <textarea id="draft-idea" ref={idea} maxLength={3000} rows={3} placeholder="Describe your idea in your own words…" />
      <VoiceButton target={idea} language={voiceLanguage} notify={setMessage} />
      <div className="draft-choices">
        <label>Tone<select aria-label="Tone" value={tone} onChange={event => setTone(event.target.value)}>
          <option value="">Choose a tone</option>
          {["Casual", "Friendly", "Formal", "Enthusiastic", "Custom"].map(value => <option key={value}>{value}</option>)}
        </select></label>
        <label>Post language<select aria-label="Post language" value={language} onChange={event => setLanguage(event.target.value)}>
          {["Match my idea", "English", "Hindi", "Hinglish"].map(value => <option key={value}>{value}</option>)}
        </select></label>
      </div>
      {tone === "Custom" && <label>Describe the tone<input value={custom} maxLength={100} onChange={event => setCustom(event.target.value)} /></label>}
      {generated && <label>What would you like to change?<input id="draft-refinement" value={instruction}
        placeholder="Make it shorter…" maxLength={500} onChange={event => setInstruction(event.target.value)} /></label>}
      <small>Generating or refining sends your drafting text to Google.</small>
      <div className="draft-buttons">
        <button type="button" className={generated ? "quiet" : "primary"} onClick={() => generate(false)}>Generate draft</button>
        {generated && <button type="button" className="primary" onClick={() => generate(true)}>Refine draft</button>}
      </div>
    </div>
    <p className="draft-status" role="status">{busy ? "Drafting…" : message}</p>
  </fieldset>;
}
