// The view's render module, in Solid JSX. It follows the kit's island
// contract: mount(host, ctx) -> { unmount }. Solid comes from the gate's kit,
// through the import map the gate writes (spec v2 part 6).
//
// The inspector lists the corpus and, for the small fixtures, parses the
// bytes it was given in this frame's own JS — the model's reader is parse
// only, so the frame never hands the bytes to WebAssembly.

import { render } from "@solidjs/web";
import { createMemo, createSignal, For, Show } from "solid-js";
import {
  type Answer,
  fromAnswer,
  fromOutput,
  INSPECT,
  type Report,
  type Row,
  readWasm,
  type Step,
  size,
  unbase64,
  type WasmFacts,
  waiting,
} from "./inspector.model.js";
import { connect } from "./source.js";

type Seen = { report: Step<Report | null>; answer: Step<Answer | null>; picked: string | null };

function factsOf(report: Report, entry: string): { facts: WasmFacts; note?: string } | null {
  const embed = report.embeds?.find((e) => e.entry === entry);
  if (!embed) return null;
  const bytes = unbase64(embed.base64);
  if (bytes === null)
    return {
      facts: { shape: "not-wasm", sections: [], imports: [], exports: [], sharedMemoryImport: false, hasNameSection: false },
      note: "the payload was no base64",
    };
  return { facts: readWasm(bytes) };
}

function verdictClass(row: Row): string {
  return row.verdict === "accept" ? "verdict-accept" : "verdict-refuse";
}

function Inspector(props: { seen: () => Seen; onPick: (entry: string) => void; onInspect: () => void }) {
  const report = createMemo(() => {
    const s = props.seen().report;
    return s.state === "ok" ? s.value : null;
  });
  const said = createMemo(() => {
    const s = props.seen().answer;
    return s.state === "ok" ? s.value : null;
  });
  const failedWhy = createMemo(() => {
    const s = props.seen().report;
    return s.state === "failed" ? s.why : null;
  });
  const picked = createMemo(() => {
    const r = report();
    const name = props.seen().picked;
    return r && name ? (r.rows.find((row) => row.entry === name) ?? null) : null;
  });
  const pickedFacts = createMemo(() => {
    const r = report();
    const row = picked();
    return r && row ? factsOf(r, row.entry) : null;
  });
  return (
    <section class="inspector" aria-live="polite">
      <header class="inspector-head">
        <h1>Complex-wasm inspector</h1>
        <Show when={report()} keyed>
          {(r) => (
            <p class="inspector-summary">
              {r.rows.length} modules, {size(r.totalBytes)} of a {size(r.totalBudgetBytes)} corpus budget · spec {r.spec}
            </p>
          )}
        </Show>
        <Show when={said()} keyed>
          {(a) => (
            <p class="inspector-answer">
              the driver read the corpus aloud for {a.for}: {a.rows.filter((x) => x.agrees).length}/{a.rows.length} rows agree with their rule table
            </p>
          )}
        </Show>
        <button type="button" class="inspect-button" onClick={props.onInspect}>
          Read the corpus aloud
        </button>
      </header>
      <Show
        when={report()}
        keyed
        fallback={<p class="inspector-empty">{failedWhy() !== null ? `the host could not answer: ${failedWhy()}` : "waiting for the host's last run…"}</p>}
      >
        {(r) => (
          <div class="inspector-grid">
            <table class="corpus-table">
              <thead>
                <tr>
                  <th>module</th>
                  <th>size</th>
                  <th>verdict</th>
                  <th>vs. expected</th>
                </tr>
              </thead>
              <tbody>
                <For each={r.rows}>
                  {(row) => (
                    <tr class={props.seen().picked === row.entry ? "picked" : ""} onClick={() => props.onPick(row.entry)}>
                      <td class="entry-name">{row.entry}</td>
                      <td>{size(row.bytes)}</td>
                      <td class={verdictClass(row)}>{row.verdict}</td>
                      <td>{row.agrees ? "agrees" : `DISAGREES (expected ${row.expected})`}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <Show when={picked()} keyed>
              {(row) => (
                <div class="detail">
                  <h2>{row.entry}</h2>
                  <p class="detail-what">{row.what}</p>
                  <p class="detail-rule">
                    {row.rule} <span class="detail-spec">({row.spec})</span>
                  </p>
                  <ul class="detail-reasons">
                    <For each={row.reasons}>{(why) => <li>{why}</li>}</For>
                  </ul>
                  <Show when={!row.agrees}>
                    <p class="detail-disagree">
                      the audit and the rule table disagree: {row.verdict} where the table expects {row.expected}.
                    </p>
                  </Show>
                  <Show when={pickedFacts()} keyed>
                    {({ facts, note }) => (
                      <dl class="facts">
                        <dt>parsed in this frame</dt>
                        <dd>
                          {note ??
                            `${facts.shape}, ${facts.sections.length} sections, ${facts.imports.length} imports, ${facts.exports.length} exports${facts.error ? `, ${facts.error}` : ""}`}
                        </dd>
                        <Show when={facts.imports.length > 0}>
                          <dt>imports</dt>
                          <dd class="facts-list">
                            {facts.imports.slice(0, 12).join(", ")}
                            {facts.imports.length > 12 ? `, +${facts.imports.length - 12} more` : ""}
                          </dd>
                        </Show>
                        <Show when={facts.exports.length > 0}>
                          <dt>exports</dt>
                          <dd class="facts-list">
                            {facts.exports.slice(0, 12).join(", ")}
                            {facts.exports.length > 12 ? `, +${facts.exports.length - 12} more` : ""}
                          </dd>
                        </Show>
                        <dt>shared memory import</dt>
                        <dd>{facts.sharedMemoryImport ? "yes — refused shape" : "no"}</dd>
                        <dt>name section</dt>
                        <dd>{facts.hasNameSection ? "present" : "absent"}</dd>
                      </dl>
                    )}
                  </Show>
                  <Show when={!pickedFacts()}>
                    <p class="facts-none">
                      its bytes stay at the build: {size(row.bytes)} is past what a frame should carry, so the facts above are the build's own measurements
                      (sha256 {row.sha256.slice(0, 12)}…).
                    </p>
                  </Show>
                </div>
              )}
            </Show>
          </div>
        )}
      </Show>
    </section>
  );
}

export function mount(host: HTMLElement, ctx: { signal: AbortSignal }): { unmount: () => void } {
  const [seen, setSeen] = createSignal<Seen>({ report: waiting, answer: { state: "waiting" }, picked: null });
  host.replaceChildren();
  const dispose = render(
    () => (
      <Inspector
        seen={seen}
        onPick={(entry) => setSeen((s) => ({ ...s, picked: entry }))}
        onInspect={() => {
          void channel.press(INSPECT, {}).then((a) => {
            if (!ctx.signal.aborted) setSeen((s) => ({ ...s, answer: fromAnswer(a) }));
          });
        }}
      />
    ),
    host,
  );
  const channel = connect(window);
  void channel.output.then((r) => {
    if (ctx.signal.aborted) return;
    setSeen({ report: fromOutput(r), answer: { state: "waiting" }, picked: null });
  });
  return {
    unmount: () => {
      channel.close();
      dispose();
    },
  };
}
