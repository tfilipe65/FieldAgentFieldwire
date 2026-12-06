"use client";
import { useState } from "react";

/** A safeguard for deleting a lot at once: the red button stays off until the word shown is typed. The server checks the word again. */
export function TypeToConfirm({ word, prompt, buttonLabel, fieldName = "confirm_word" }: { word: string; prompt: string; buttonLabel: string; fieldName?: string }) {
  const [typed, setTyped] = useState("");
  const ok = typed.trim().toLowerCase() === word.toLowerCase();
  return (
    <>
      <label className="f" style={{ marginTop: 10 }}>
        <span>{prompt}</span>
        <input name={fieldName} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoFocus placeholder={word} />
      </label>
      <button className="danger" disabled={!ok} style={{ marginTop: 14 }}>{buttonLabel}</button>
    </>
  );
}
