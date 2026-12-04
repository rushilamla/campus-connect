"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "./Icon";

interface Recognition {
  lang: string;
  continuous: boolean;
  onresult: ((event: { resultIndex: number; results: SpeechRecognitionResultList }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export function VoiceButton({ target, language, notify }: {
  target: RefObject<HTMLTextAreaElement | null>;
  language: string;
  notify: (message: string) => void;
}) {
  const session = useRef<Recognition | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    const field = target.current;
    function cancel() {
      const active = session.current;
      if (!active) return;
      session.current = null;
      active.abort();
      setListening(false);
    }
    function focus(event: Event) {
      if (event.target !== field && !(event.target instanceof Node && button.current?.contains(event.target))) cancel();
    }
    function checkLimit() {
      if (field && field.value.length >= field.maxLength) cancel();
    }
    document.addEventListener("focusin", focus);
    document.addEventListener("pointerdown", focus);
    field?.addEventListener("input", checkLimit);
    field?.form?.addEventListener("submit", cancel);
    return () => {
      document.removeEventListener("focusin", focus);
      document.removeEventListener("pointerdown", focus);
      field?.removeEventListener("input", checkLimit);
      field?.form?.removeEventListener("submit", cancel);
      cancel();
    };
  }, [target]);

  function toggle() {
    if (session.current) {
      session.current.stop();
      return;
    }
    const field = target.current;
    if (!field) return;
    const browser = window as Window & {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) return notify("Voice typing is unavailable in this browser. You can still type.");
    if (field.value.length >= field.maxLength && field.selectionStart === field.selectionEnd)
      return notify("This field is full. Select or remove text to dictate more.");
    field.focus();
    const active = new Engine();
    session.current = active;
    active.lang = language || (/^hi\b/i.test(navigator.language) ? "hi-IN" : "en-IN");
    active.continuous = true;
    active.onresult = event => {
      if (session.current !== active) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (!result.isFinal) continue;
        const words = result[0].transcript.trim();
        if (!words) continue;
        const start = field.selectionStart, end = field.selectionEnd;
        const before = field.value.slice(0, start), after = field.value.slice(end);
        const prefix = before && !/\s$/.test(before) && !/^[.,!?।]/.test(words) ? " " : "";
        const suffix = after && !/^[\s.,!?।]/.test(after) ? " " : "";
        const room = field.maxLength - before.length - after.length;
        const insertion = (prefix + words + suffix).slice(0, room).replace(/[\uD800-\uDBFF]$/, "");
        field.setRangeText(insertion, start, end, "end");
        field.dispatchEvent(new Event("input", { bubbles: true }));
        if (insertion.length >= room || insertion.length < (prefix + words + suffix).length) {
          if (session.current === active) active.stop();
          notify("Character limit reached.");
          break;
        }
      }
    };
    active.onerror = event => {
      if (session.current !== active) return;
      notify(event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Microphone access was denied. Allow it in your browser or continue typing."
        : "Voice typing stopped. Check your microphone or continue typing.");
    };
    active.onend = () => {
      if (session.current !== active) return;
      session.current = null;
      setListening(false);
    };
    try {
      notify("");
      active.start();
      setListening(true);
    } catch {
      active.onend();
      notify("Couldn’t start voice typing. Check your microphone or continue typing.");
    }
  }

  return <button type="button" className="voice-button" ref={button} onClick={toggle}
    aria-pressed={listening} aria-label={listening ? "Stop voice typing" : "Start voice typing"}
    title={listening ? "Stop voice typing" : "Start voice typing"}>
    <Icon name="mic" size={18} />{listening && <span>Listening…</span>}
  </button>;
}
