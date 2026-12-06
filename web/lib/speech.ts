"use client";

import { useEffect, useRef, useState } from "react";

// Voice to text with the browser's own speech recognition (Web Speech API). Where the browser
// has none, `supported` is false and the page hides the button. Vigil receives only the text the
// browser hands back; in Chrome the audio itself goes through Google's speech service.

type Recognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type RecognitionCtor = new () => Recognition;

const ctor = (): RecognitionCtor | null => {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const SPEECH_NOTE = "Voice uses your browser's own speech recognition (in Chrome that goes through Google's speech service); no audio reaches Vigil or Groq.";

export function useSpeech(onText: (text: string) => void): { supported: boolean; listening: boolean; toggle: () => void } {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const cb = useRef(onText);
  cb.current = onText;
  useEffect(() => {
    setSupported(!!ctor());
    return () => rec.current?.stop();
  }, []);
  const toggle = () => {
    const Ctor = ctor();
    if (!Ctor) return;
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = new Ctor();
    r.lang = "en-US";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript?.trim();
      if (said) cb.current(said);
    };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    try {
      r.start();
    } catch {
      setListening(false);
    }
  };
  return { supported, listening, toggle };
}

/** The voice button, shown only where the browser can listen. */
export function micLabel(listening: boolean): string {
  return listening ? "Stop" : "Speak";
}
