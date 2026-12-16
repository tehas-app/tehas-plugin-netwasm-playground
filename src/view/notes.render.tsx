// The notes view's render module, in Solid JSX, on the island contract like
// hello.render.tsx.

import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { type Nota, type SeenNotes, seenNotes, status } from "./notes.model.js";
import { connect } from "./source.js";

function Notes(props: { seen: () => SeenNotes }) {
  const notes = (): Nota[] => {
    const s = props.seen();
    return s.state === "ok" ? s.notes : [];
  };
  return (
    <section class="notes" aria-live="polite">
      <h1>Nota del die</h1>
      <p class="notes-status">{status(props.seen())}</p>
      <ol class="notes-list">
        <For each={notes()}>
          {(n) => (
            <li class="nota" data-id={n.id}>
              <h2 class="nota-title">{n.title}</h2>
              <p class="nota-day">{n.day}</p>
              <p class="nota-text">{n.text}</p>
            </li>
          )}
        </For>
      </ol>
    </section>
  );
}

export function mount(host: HTMLElement, ctx: { signal: AbortSignal }): { unmount: () => void } {
  const [seen, setSeen] = createSignal<SeenNotes>({ state: "waiting" });
  host.replaceChildren();
  const dispose = render(() => <Notes seen={seen} />, host);
  const channel = connect(window);
  void channel.output.then((r) => {
    if (!ctx.signal.aborted) setSeen(seenNotes(r));
  });
  return {
    unmount: () => {
      channel.close();
      dispose();
    },
  };
}
