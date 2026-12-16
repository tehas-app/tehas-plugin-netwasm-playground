// What the stub saw, for the simulator and the tests to read.
export const stand = {
  files: new Map<string, Uint8Array>(),
  logs: [] as string[],
  /** A reason to refuse every write with, or null. */
  refuseWrites: null as string | null,
  /** The product's repository for git.*: commits by id, each a tree of path to bytes. */
  repo: {
    head: "",
    defaultBranch: "main",
    trees: {} as Record<string, Record<string, Uint8Array>>,
    /** A repository's own left-out paths, as its .tehas/tehas.toml [plugin] table adds them. */
    leftOut: [] as string[],
    /** The working tree's status at head, for git.status. */
    status: [] as { path: string; kind: "added" | "modified" | "deleted" | "renamed" | "other" }[],
    /** Paths .gitignore holds, for git.files. */
    ignored: [] as string[],
  },
  /** The product's history, newest first, for git.log. */
  gitLog: [] as { sha: string; subject: string; author: string; time: number; paths: string[] }[],
  /** The model's answers, in order, for model.chat. */
  modelReplies: [] as { text: string; tokens: number }[],
  /** Where run.module finds dist/ in a test, or null for the plugin's root. */
  moduleRoot: null as string | null,
  /** What run.module ran, in order. */
  moduleCalls: [] as { entry: string; argv: string[]; env: Record<string, string> }[],
  /** What model.chat was asked, in order. */
  modelCalls: [] as unknown[],
  /**
   * The raw sources behind the `history` grant, file name to text (core's
   * wiki-collect writes them; floating spec part 5), read-only at
   * /history/<name>. Tests set it.
   */
  historyFiles: new Map<string, string>(),
  /** Tokens model.chat has spent this run; newRun() zeroes it. */
  modelSpent: 0,
  /** This run's reads of each live name; newRun() clears it. */
  liveReads: new Map<string, number>(),
  /** The run's grants in place of the manifest's, or null. */
  asks: null as string[] | null,
  /** Why the run started (ctx.trigger), or null when a test doesn't say. */
  trigger: null as string | null,
  /**
   * A new run: its own model budget, live reads and trigger. Files, logs
   * and modelCalls stay: modelCalls counts every call since reset(),
   * across runs, while modelSpent is this run's alone.
   */
  newRun(trigger: string | null = null) {
    this.modelSpent = 0;
    this.liveReads.clear();
    this.trigger = trigger;
  },
  reset() {
    this.files.clear();
    this.logs.length = 0;
    this.refuseWrites = null;
    this.asks = null;
    this.gitLog = [];
    this.repo = { head: "", defaultBranch: "main", trees: {}, leftOut: [], status: [], ignored: [] };
    this.moduleCalls = [];
    this.moduleRoot = null;
    this.modelReplies = [];
    this.modelCalls = [];
    this.historyFiles.clear();
    this.modelSpent = 0;
    this.liveReads.clear();
    this.trigger = null;
  },
};
