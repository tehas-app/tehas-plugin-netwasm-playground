// The view's render module, in Solid JSX. It follows the kit's island
// contract: mount(host, ctx) -> { unmount }. Solid comes from the gate's kit,
// through the import map the gate writes (spec v2 part 6).

import { render } from "@solidjs/web";
import { createSignal, For } from "solid-js";
import { fromAnswer, fromOutput, HELLO, type Seen, view, waiting } from "./hello.model.js";
import { connect } from "./source.js";

function Hello(props: { seen: () => Seen }) {
  const shown = () => view(props.seen());
  return (
    <section class="hello" aria-live="polite">
      <h1 class="hello-message">{shown().headline}</h1>
      <ol class="hello-hops">
        <For each={shown().hops}>
          {(hop) => (
            <li class="hop" data-state={hop.state}>
              <span class="hop-name">{hop.name}</span> <span class="hop-text">{hop.text}</span>
            </li>
          )}
        </For>
      </ol>
    </section>
  );
}

export function mount(host: HTMLElement, ctx: { signal: AbortSignal }): { unmount: () => void } {
  const [seen, setSeen] = createSignal<Seen>(waiting);
  host.replaceChildren();
  const dispose = render(() => <Hello seen={seen} />, host);
  const channel = connect(window);
  void channel.output.then((r) => {
    if (ctx.signal.aborted) return;
    const output = fromOutput(r);
    setSeen({ output, answer: { state: "waiting" } });
    if (output.state !== "ok") return;
    void channel.press(HELLO, {}).then((a) => {
      if (!ctx.signal.aborted) setSeen({ output, answer: fromAnswer(a) });
    });
  });
  return {
    unmount: () => {
      channel.close();
      dispose();
    },
  };
}
