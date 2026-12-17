// Card eligibility within one card set (set code). Derived from the game record, never stored in the
// frozen snapshot, never part of the set code.
import { gameNo, type GameRecord } from './game';
import type { Exclusion, Forfeit, Round, Winner } from './types';

export type CardState =
  | { status: 'eligible' }
  /** accepted winner of an earlier game in this series */
  | { status: 'won'; game: number; round: number; roundName: string; prize: string; atDraw: number; time: number }
  /** gave up a prize: in the current game (cannot win again in it) or in an earlier game with series scope */
  | { status: 'forfeited'; game: number; round: number; roundName: string; reason: string; shownOnScreen: boolean; scope: 'game' | 'series'; current: boolean }
  | { status: 'excluded'; source: Exclusion['source']; reason: string };

export type BlockedState = Exclude<CardState, { status: 'eligible' }>;

const wonState = (game: number, rounds: Round[], w: Winner): BlockedState => ({
  status: 'won',
  game,
  round: w.round,
  roundName: rounds[w.round]?.name ?? '',
  prize: rounds[w.round]?.prize ?? '',
  atDraw: w.atDraw,
  time: w.time,
});

const forfeitState = (game: number, rounds: Round[], f: Forfeit, current: boolean): BlockedState => ({
  status: 'forfeited',
  game,
  round: f.round,
  roundName: rounds[f.round]?.name ?? '',
  reason: f.reason,
  shownOnScreen: f.shownOnScreen,
  scope: f.scope,
  current,
});

/**
 * Cards that cannot win in the CURRENT game, with the reason. Winners of the current game are not
 * listed here: within a game the existing rules apply (allowRepeatWinners).
 */
export function blockedCards(g: GameRecord): Map<number, BlockedState> {
  const out = new Map<number, BlockedState>();
  const put = (no: number, st: BlockedState) => {
    if (!out.has(no)) out.set(no, st);
  };
  for (const e of g.exclusions ?? []) put(e.cardNo, { status: 'excluded', source: e.source, reason: e.reason });
  for (const a of g.series?.games ?? []) {
    for (const w of a.winners) put(w.cardNo, wonState(a.no, a.rounds, w));
    for (const f of a.forfeits) if (f.scope === 'series') put(f.cardNo, forfeitState(a.no, a.rounds, f, false));
  }
  for (const f of g.forfeits ?? []) put(f.cardNo, forfeitState(gameNo(g), g.config.rounds, f, true));
  return out;
}

/** Card numbers that can never trigger a winner in the current game */
export function blockedSet(g: GameRecord): Set<number> {
  return new Set(blockedCards(g).keys());
}

export function cardState(g: GameRecord, no: number): CardState {
  return blockedCards(g).get(no) ?? { status: 'eligible' };
}

/** "ใบที่ลุ้นรางวัลได้ X / N": cards of the set that are not blocked in the current game */
export function eligibleCount(g: GameRecord): { eligible: number; total: number } {
  const lo = g.config.startNumber;
  const hi = lo + g.config.cardCount - 1;
  let blocked = 0;
  for (const no of blockedCards(g).keys()) if (no >= lo && no <= hi) blocked++;
  return { eligible: g.config.cardCount - blocked, total: g.config.cardCount };
}

/** Series: eligible count once the current game is archived (its winners and series-scope forfeits drop out) */
export function eligibleNextGame(g: GameRecord): { eligible: number; total: number } {
  const s = g.series;
  if (!s) return eligibleCount(g);
  const archived = { no: s.index + 1, rounds: g.config.rounds, draws: [], winners: g.winners, forfeits: g.forfeits ?? [], currentRound: 0, endedAt: 0 };
  return eligibleCount({ ...g, forfeits: [], series: { ...s, games: [...s.games, archived] } });
}

/** Parse "12, 45, 100-105" -> card numbers (throws a Thai message on bad input) */
export function parseCardList(input: string, lo: number, hi: number): number[] {
  const out = new Set<number>();
  for (const part of input.replace(/\s*[-–]\s*/g, '-').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean)) {
    const m = part.replace(/^#/, '').match(/^(\d+)(?:\s*[-–]\s*#?(\d+))?$/);
    if (!m) throw new Error(`อ่านเลขใบ “${part}” ไม่ได้ — ใช้รูปแบบ 12, 45, 100-105`);
    const a = parseInt(m[1], 10);
    const b = m[2] ? parseInt(m[2], 10) : a;
    const [from, to] = a <= b ? [a, b] : [b, a];
    if (from < lo || to > hi) throw new Error(`เลขใบต้องอยู่ระหว่าง ${lo}–${hi}`);
    if (to - from > 5000) throw new Error('ช่วงเลขใบกว้างเกินไป');
    for (let n = from; n <= to; n++) out.add(n);
  }
  return [...out].sort((x, y) => x - y);
}
