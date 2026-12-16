// The view's one channel to its host element (spec v2 rev 5 part 6.3, H8).
// The host transfers one MessagePort per frame load; the view takes the
// first, ignores any other, and talks only on that port, never on
// `parent.postMessage`. A new load gets a new port, so old nonces are dead.
//
// Messages carry `type` and `v` (1): the view sends `ready` and `press`; the
// host sends `context`, `output`, `answer` and `error`. On each `ready` the
// host sends `context` first (where the view shows: part, view, theme,
// locale; nothing of the person), then `output`. This view needs none of
// the context, so it takes the message and does nothing with it. Each host
// message may gain fields, which a view ignores, and a type it does not
// know is ignored. The host issues each press's
// single-use nonce, as `next` in `output` and `answer`. It caps message size
// and rate and allows one press in flight; a drop comes back as `error`
// (`too-large`, `too-many`, `busy`).
//
// The handshake (rev 6, tehas-factory#3350): the first message is
// `{type: "port", v: 1}` from the parent with exactly one port; the view
// drops anything before it and takes no second port.

export const V = 1;

export type Read<T> = { state: "ok"; value: T } | { state: "failed"; why: string };
/** The last run's output: each file's name, relative to the run's out folder, to its text. */
export type Files = Readonly<Record<string, string>>;

type HostMessage =
  | { type: "context"; v: number }
  /** `run` is null while the plugin has no output yet. `files` names each file relative to the run's out folder, such as `hello.json`. */
  | { type: "output"; v: number; run: { id: string; at: string } | null; files: Record<string, string>; next?: string }
  | { type: "answer"; v: number; nonce: string; result?: unknown; error?: { code: string; text: string }; next?: string }
  | { type: "error"; v: number; code: string; text: string };

export interface Channel {
  /** The output the host pushes on `ready`. */
  readonly output: Promise<Read<Files>>;
  /** Presses `action` once; one press in flight at a time. */
  press(action: string, args: Readonly<Record<string, unknown>>): Promise<Read<unknown>>;
  /** Lets go of the window listener, the timer and the port; a press in flight fails. Call it on unmount. */
  close(): void;
}

/** What a view needs of its window: the parent, and its messages. */
export interface Frame {
  readonly parent: unknown;
  addEventListener(type: "message", fn: (e: MessageEvent) => void): void;
  removeEventListener(type: "message", fn: (e: MessageEvent) => void): void;
}

const said = (m: { code: string; text: string }) => `${m.code}: ${m.text}`;

function isHostMessage(d: unknown): d is HostMessage {
  if (typeof d !== "object" || d === null) return false;
  const m = d as Record<string, unknown>;
  if (m.v !== V) return false;
  if (m.type === "context") return true;
  if (m.type === "output") return typeof m.files === "object" && m.files !== null;
  if (m.type === "answer") return typeof m.nonce === "string";
  return m.type === "error" && typeof m.code === "string" && typeof m.text === "string";
}

/** Opens the channel: waits for the host's port, then says `ready`. */
export function connect(frame: Frame, waitMs = 5000): Channel {
  let port: MessagePort | null = null;
  let pending: { nonce: string; done: (r: Read<unknown>) => void } | null = null;
  // The host's next single-use nonce; a press spends it.
  let next: string | null = null;
  let gotOutput: (r: Read<Files>) => void = () => undefined;
  const output = new Promise<Read<Files>>((ok) => {
    gotOutput = ok;
  });
  const timer = setTimeout(() => gotOutput({ state: "failed", why: "no port from the host" }), waitMs);

  const onMessage = (e: MessageEvent) => {
    const p = e.ports[0];
    const d = e.data as { type?: unknown; v?: unknown } | null;
    if (e.source !== frame.parent || e.ports.length !== 1 || !p || d?.type !== "port" || d.v !== V) return;
    frame.removeEventListener("message", onMessage);
    port = p;
    port.onmessage = (m: MessageEvent) => {
      const d: unknown = m.data;
      if (!isHostMessage(d)) return;
      if ((d.type === "output" || d.type === "answer") && typeof d.next === "string") next = d.next;
      if (d.type === "output") {
        clearTimeout(timer);
        gotOutput({ state: "ok", value: d.files });
      } else if (d.type === "answer" && pending && d.nonce === pending.nonce) {
        const done = pending.done;
        pending = null;
        done(d.error ? { state: "failed", why: said(d.error) } : { state: "ok", value: d.result });
      } else if (d.type === "error") {
        if (pending) {
          const done = pending.done;
          pending = null;
          done({ state: "failed", why: said(d) });
        } else {
          clearTimeout(timer);
          gotOutput({ state: "failed", why: said(d) });
        }
      }
    };
    port.postMessage({ type: "ready", v: V });
  };
  frame.addEventListener("message", onMessage);

  let closed = false;
  return {
    output,
    close() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      frame.removeEventListener("message", onMessage);
      if (port) {
        port.onmessage = null;
        port.close();
      }
      gotOutput({ state: "failed", why: "the view closed" });
      if (pending) {
        const done = pending.done;
        pending = null;
        done({ state: "failed", why: "the view closed" });
      }
    },
    press(action, args) {
      if (closed) return Promise.resolve({ state: "failed", why: "the view closed" });
      if (!port) return Promise.resolve({ state: "failed", why: "no port from the host" });
      if (pending) return Promise.resolve({ state: "failed", why: "a press is in flight" });
      const n = next;
      if (n === null) return Promise.resolve({ state: "failed", why: "no nonce from the host" });
      next = null;
      const live = port;
      return new Promise((done) => {
        pending = { nonce: n, done };
        live.postMessage({ type: "press", v: V, action, nonce: n, args });
      });
    },
  };
}
