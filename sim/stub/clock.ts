// The stub's clock. On a factory the operator answers the engine's clock
// (spec v2 part 1); here the stub does, with a random time in the year 2000,
// so a greeting's time is plainly test data. A clock run's ctx.clock is
// made here too, as core computes it (floating spec 1.6).
import type { Clock } from "#dist/driver/identity.js";
import { parseClock } from "../../scripts/grants.ts";
import type { Random } from "./random.ts";

const RealDate = globalThis.Date;

/** Makes `new Date()` and `Date.now()` answer from `r` until `restore`. */
export function useClock(r: Random): () => void {
  class StubDate extends RealDate {
    constructor(...args: [] | [string | number | Date]) {
      if (args.length === 0) super(r.time().getTime());
      else super(args[0]);
    }
    static override now() {
      return r.time().getTime();
    }
  }
  globalThis.Date = StubDate as DateConstructor;
  return () => {
    globalThis.Date = RealDate;
  };
}

/** The zones a stub host may have; more than one, so a driver can't take local for due. */
const ZONES = ["UTC", "Europe/Helsinki", "America/New_York"];
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** Monday 3 January 2000; a clock day is counted from it. */
const FIRST_MONDAY = Date.UTC(2000, 0, 3);

/** `t` as the wall time of `zone`, YYYY-MM-DDTHH:MM. */
function wallTime(t: number, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new RealDate(t));
  const p = (type: string) => parts.find((x) => x.type === type)?.value ?? "";
  return `${p("year")}-${p("month")}-${p("day")}T${p("hour")}:${p("minute")}`;
}

/**
 * The first moment whose wall time in `zone` is `local`, or, for a time in
 * the hour summer time skips, the first minute after the gap (floating spec
 * 1.6). The search runs between the zone's offsets a day either side.
 */
function instantOf(local: string, zone: string): number {
  const asUtc = RealDate.parse(`${local}:00Z`);
  const offset = (t: number) => RealDate.parse(`${wallTime(t, zone)}:00Z`) - t;
  const offsets = [offset(asUtc - DAY), offset(asUtc + DAY)];
  const last = asUtc - Math.min(...offsets);
  let t = asUtc - Math.max(...offsets);
  while (t < last && wallTime(t, zone) < local) t += MINUTE;
  return t;
}

/**
 * A clock run's ctx.clock for the schedule word in `asks`, or undefined with
 * none. Random test data: a due in the year 2000, a zone from ZONES, and 1
 * to 3 missed dues. A clock: due falls on one of its days at one of its
 * times; an every: due on a whole minute.
 */
export function clockContext(asks: readonly string[], r: Random): Clock | undefined {
  const word = asks.find((a) => a.startsWith("every:") || a.startsWith("clock:"));
  if (word === undefined) return undefined;
  const zone = ZONES[r.next() % ZONES.length] ?? "UTC";
  let due = Math.floor(r.time().getTime() / MINUTE) * MINUTE;
  const clock = parseClock(word);
  if ("days" in clock && clock.days.length > 0) {
    // Weeks 0 to 50 keep the day, and its UTC due, inside the year 2000.
    const day = clock.days[r.next() % clock.days.length] ?? 0;
    const date = new RealDate(FIRST_MONDAY + ((r.next() % 51) * 7 + day) * DAY).toISOString().slice(0, 10);
    due = instantOf(`${date}T${clock.times[r.next() % clock.times.length] ?? "00:00"}`, zone);
  }
  return { word, due: new RealDate(due).toISOString(), local: wallTime(due, zone), zone, missed: 1 + (r.next() % 3) };
}
