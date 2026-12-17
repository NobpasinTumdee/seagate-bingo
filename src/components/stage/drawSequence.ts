// Pure planning of the TV draw animation. The draw itself is already committed and persisted before
// any of this runs: the animation only decides how to *present* the new balls (or not at all).
import { MAX_BATCH, type DrawAnimStyle } from '../../core/game';
import { drawTiming, type PublicState } from '../../state/publicState';

export type DrawTimingT = ReturnType<typeof drawTiming>;

export type DrawPlan =
  /** nothing new */
  | { kind: 'same' }
  /** first state after a (re)load, an undo, or a jump we cannot animate: show the final state at once */
  | { kind: 'jump' }
  | { kind: 'animate'; before: number[]; values: number[]; style: DrawAnimStyle; reduced: boolean; timing: DrawTimingT };

const sameArr = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * prev = the draws the stage showed last (null right after mount = a reload: never replay).
 * Animates only when the new draws extend prev by one batch (1..10 balls with one batch id).
 */
export function planDraw(prev: number[] | null, ps: Pick<PublicState, 'draws' | 'batchIds' | 'settings'>, reduced: boolean): DrawPlan {
  const draws = ps.draws;
  if (prev && sameArr(prev, draws)) return { kind: 'same' };
  if (!prev) return { kind: 'jump' };
  const k = draws.length - prev.length;
  if (k < 1 || k > MAX_BATCH || !sameArr(prev, draws.slice(0, prev.length))) return { kind: 'jump' };
  if (k > 1) {
    const ids = ps.batchIds;
    if (!ids || ids.length !== draws.length) return { kind: 'jump' };
    const id = ids[prev.length];
    if (!ids.slice(prev.length).every((x) => x === id)) return { kind: 'jump' };
  }
  const style: DrawAnimStyle = ps.settings.drawAnim === 'classic' ? 'classic' : 'hdd';
  return { kind: 'animate', before: prev, values: draws.slice(prev.length), style, reduced, timing: drawTiming(ps.settings.speed, reduced, k, style) };
}

export type SeqEvent = { at: number; type: 'reveal'; i: number } | { at: number; type: 'fly' } | { at: number; type: 'done' };

/** reveal each ball in order, then fly to the board, then done (same timing as the original for 1 classic ball) */
export function timeline(t: DrawTimingT): SeqEvent[] {
  const ev: SeqEvent[] = t.reveals.map((at, i) => ({ at, type: 'reveal', i }));
  const last = t.reveals[t.reveals.length - 1];
  if (t.fly) ev.push({ at: last + t.settle, type: 'fly' });
  ev.push({ at: last + t.settle + t.fly, type: 'done' });
  return ev;
}

export type Timers = { set: (fn: () => void, ms: number) => number; clear: (id: number) => void };
const browserTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms) as unknown as number, clear: (id) => clearTimeout(id) };

/** Schedule every event; returns a cancel function that clears all pending timers */
export function runTimeline(events: SeqEvent[], on: (e: SeqEvent) => void, timers: Timers = browserTimers): () => void {
  const ids = events.map((e) => timers.set(() => on(e), e.at));
  return () => ids.forEach((id) => timers.clear(id));
}

// ---------- hard drive choreography ----------
export type Seek = { at: number; dur: number; track: number; ball: number; final: boolean };
export type Stream = { from: number; to: number; ball: number };

/** Small deterministic hash -> [0, 1) (presentation only: track positions) */
function frac(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) h = Math.imul(h ^ (p & 0xffff), 16777619) ^ (p >>> 16);
  return ((h >>> 0) % 10007) / 10007;
}

/**
 * Seeks of the actuator and data streams for each ball. Ball 0: spin-up, a few quick seeks, a final
 * seek and a read. Each further ball: one fast seek + read. Track positions in [0, 1] (inner..outer).
 */
export function hddPlan(t: DrawTimingT, values: number[]): { spinUp: number; seeks: Seek[]; streams: Stream[] } {
  const seeks: Seek[] = [];
  const streams: Stream[] = [];
  const first = t.reveals[0];
  const spinUp = Math.round(first * 0.22);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const at = spinUp + Math.round(((first * 0.5) / n) * i);
    seeks.push({ at, dur: Math.round(Math.min(220, first * 0.07)), track: 0.1 + 0.8 * frac(values[0], i, 7), ball: 0, final: false });
  }
  const finalAt = Math.round(first * 0.74);
  seeks.push({ at: finalAt, dur: Math.round(Math.min(240, first * 0.07)), track: 0.15 + 0.7 * frac(values[0], 99), ball: 0, final: true });
  streams.push({ from: finalAt + Math.round(first * 0.06), to: first, ball: 0 });
  for (let b = 1; b < values.length; b++) {
    const start = t.reveals[b - 1];
    const each = t.reveals[b] - start;
    const at = start + Math.round(each * 0.12);
    seeks.push({ at, dur: Math.round(Math.min(180, each * 0.25)), track: 0.12 + 0.76 * frac(values[b], b), ball: b, final: true });
    streams.push({ from: at + Math.round(each * 0.3), to: t.reveals[b], ball: b });
  }
  return { spinUp, seeks, streams };
}

/** Grid for 1..10 balls inside a w×h box (no scrolling) */
export function batchGrid(k: number, w: number, h: number): { size: number; pos: { x: number; y: number }[] } {
  const cols = k <= 1 ? 1 : k <= 4 ? 2 : k <= 9 ? 3 : 4;
  const rows = Math.ceil(k / cols);
  const cell = Math.min(w / cols, h / rows);
  const size = Math.floor(cell * (k === 1 ? 1 : 0.9));
  const pos: { x: number; y: number }[] = [];
  for (let i = 0; i < k; i++) {
    const r = Math.floor(i / cols);
    const inRow = r === rows - 1 ? k - r * cols : cols;
    const c = i - r * cols;
    const x = w / 2 + (c - (inRow - 1) / 2) * cell;
    const y = h / 2 + (r - (rows - 1) / 2) * cell;
    pos.push({ x, y });
  }
  return { size, pos };
}
