// The notes view's model: what the host's output means for the notes, and
// the line above the list. No DOM, no Solid, no network and no clock.
import type { Files, Read } from "./source.js";

export interface Nota {
  id: string;
  day: string;
  title: string;
  text: string;
  score?: number;
}
export type SeenNotes = { state: "waiting" } | { state: "ok"; notes: Nota[] } | { state: "failed"; why: string };

/** The timed run's notes in the last run's output: /out/notes.json, named relative to the out folder. */
export const NOTES = "notes.json";

const isNota = (v: unknown): v is Nota =>
  typeof v === "object" && v !== null && ["id", "day", "title", "text"].every((k) => typeof (v as Record<string, unknown>)[k] === "string");

/** The notes in the host's output. No file yet is no notes yet. */
export function seenNotes(r: Read<Files>): SeenNotes {
  if (r.state === "failed") return r;
  const text = r.value[NOTES];
  if (text === undefined) return { state: "ok", notes: [] };
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) && v.every(isNota) ? { state: "ok", notes: v } : { state: "failed", why: "not a list of notes" };
  } catch {
    return { state: "failed", why: "not JSON" };
  }
}

/** The line above the list. */
export function status(seen: SeenNotes): string {
  if (seen.state === "waiting") return "Loading the notes.";
  if (seen.state === "failed") return `No notes: ${seen.why}.`;
  return seen.notes.length === 0 ? "No notes yet: the timed run has not run." : `${seen.notes.length} notes, newest first.`;
}
