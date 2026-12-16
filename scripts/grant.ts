// The grants a plugin may ask for, and nothing else: the same names and the
// same refusals as the host's grant module (tehas-factory
// console/core/src/plugin/grant.rs at 737cc888e). Only the words are known
// here. Whether a part uses a grant is validate.ts's.
//
// TODO(#3297, #3301): tehas plugin check owns the vocabulary once it ships.

/** The most characters a parameterised name's value may hold. */
export const VALUE_MAX = 64;
const ACTION_MAX = 16;

/** The names with no value on them. */
export const PLAIN: readonly string[] = [
  "product",
  "history",
  "files",
  "cycles",
  "issues",
  "pages",
  "keep",
  "model:images",
  "feed:advisories",
  "industry:logs",
  "view",
  "menu",
  "record",
  "issue:draft",
  "issue:advisory",
  "net:",
  "http",
  "viewer:login",
];

/** The grants tehas knows, as a person writes them. */
export const KNOWN_GRANTS =
  "product, history, files, cycles, issues, pages, keep, model:<tokens>, model:images, feed:<name>, live:<name>, industry:<name>, view, view:<id>, skill:<id>, action:<id>, tool:<id>, menu, record, issue:draft, issue:advisory, every:<interval>, clock:<days>@HH:MM, hook:<when>:<event>, phase:<id>, answer:<name>, device:<name>, viewer:login, net:, http (an adapter's alone)";

const NOT_A_GRANT = "is not a grant 2.0 knows, of the standard's §5 and the host's own list";

const isValue = (s: string) => /^[a-z0-9._-]+$/.test(s);
const isId = (s: string) => s.length >= 1 && s.length <= ACTION_MAX && /^[a-z-]+$/.test(s);
const isNumber = (s: string) => /^[0-9]+$/.test(s);
const isSchedule = (s: string) => /^[a-z0-9@:_.-]+$/.test(s);
const isHook = (s: string) => {
  const i = s.indexOf(":");
  return i >= 0 && isValue(s.slice(0, i)) && isValue(s.slice(i + 1));
};

const FORMS: Record<string, (value: string) => boolean> = {
  model: isNumber,
  action: isId,
  tool: isId,
  view: isId,
  skill: isId,
  feed: isValue,
  live: isValue,
  industry: isValue,
  every: isValue,
  clock: isSchedule,
  hook: isHook,
  phase: isId,
  answer: isValue,
  device: isValue,
};

/** Why `word` is not a grant tehas knows, or null when it is one. */
export function grantRefusal(word: string): string | null {
  if (PLAIN.includes(word)) return null;
  const i = word.indexOf(":");
  if (i < 0) return NOT_A_GRANT;
  const front = word.slice(0, i);
  const value = word.slice(i + 1);
  if (value === "") return `${front}: wants a value after the colon`;
  // In bytes, as the host counts it.
  if (Buffer.byteLength(value) > VALUE_MAX) return `${front}: its value is over ${VALUE_MAX} characters`;
  return Object.hasOwn(FORMS, front) && FORMS[front]?.(value) ? null : NOT_A_GRANT;
}
