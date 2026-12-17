// Scripted host for tests: drives the reducer with exactly the actions Control produces (core/host).
import { buildAttemptMap, getAllCards } from '../core/cards';
import { blockedSet } from '../core/eligibility';
import { defaultConfig, gameReducer, newGame, type GameAction, type GameRecord } from '../core/game';
import { drawAction, forfeitAction, pickBalls } from '../core/host';
import { seededRng } from '../core/rng';
import type { GameConfig, Round, Winner } from '../core/types';
import { Engine } from '../core/winners';

export const FROZEN = { generatorVersion: 2 as const, setCode: 'TEST-SET1', origin: 'generated' as const, verified: true, backupPending: false };

export function rounds3(): Round[] {
  return [
    { id: 'a', name: 'รอบที่ 1', prize: 'ร่ม', winnersWanted: 2, patternIds: ['anyLine'] },
    { id: 'b', name: 'รอบที่ 2', prize: 'หูฟัง', winnersWanted: 2, patternIds: ['x'] },
    { id: 'c', name: 'รอบที่ 3', prize: 'ทีวี', winnersWanted: 1, patternIds: ['blackout'] },
  ];
}

export class Host {
  g: GameRecord;
  engine: Engine;
  private enginesKey = '';
  readonly rng: () => number;
  constructor(opts: { cardCount?: number; rounds?: Round[]; seed?: string; series?: number; cfg?: Partial<GameConfig> } = {}) {
    const seed = opts.seed ?? 'series-test';
    const cfg: GameConfig = { ...defaultConfig(), cardCount: opts.cardCount ?? 200, rounds: opts.rounds ?? rounds3(), ...opts.cfg };
    let g = newGame(0, cfg);
    g = gameReducer(g, { type: 'GENERATE', seed, attempts: buildAttemptMap(cfg, seed), config: cfg, frozen: FROZEN, now: 1 });
    this.g = g;
    this.engine = new Engine(g.config, g.seed!, g.attempts, getAllCards(g.config, g.seed!, g.attempts));
    this.enginesKey = JSON.stringify(g.config.rounds);
    this.rng = seededRng('host', seed);
    if (opts.series) this.act({ type: 'SET_ROOM_MODE', mode: 'series', planned: opts.series });
  }
  private t = 10;
  act(a: GameAction): GameRecord {
    this.g = gameReducer(this.g, { ...a, now: ++this.t * 1000 });
    const key = JSON.stringify(this.g.config.rounds);
    if (key !== this.enginesKey) {
      // rounds changed (next series game): same cards, new round patterns (like getEngine's cache key)
      this.engine = new Engine(this.g.config, this.g.seed!, this.g.attempts, this.engine.cards);
      this.enginesKey = key;
    }
    return this.g;
  }
  randInt = (n: number) => Math.floor(this.rng() * n);
  /** one press of the draw button with batch size k */
  draw(k = 1): number[] {
    const balls = pickBalls(this.g, k, this.randInt);
    if (balls.length) this.act(drawAction(this.g, this.engine, balls));
    return balls;
  }
  forfeit(w: Winner, reason = 'ไม่อยู่ในงาน', shownOnScreen = false, scope: 'game' | 'series' = 'game') {
    return this.act(forfeitAction(this.g, this.engine, w, { reason, shownOnScreen, scope }));
  }
  nextRound() {
    const res = this.engine.evaluate(this.g.draws, this.g.currentRound + 1, this.g.winners, blockedSet(this.g));
    return this.act({ type: 'NEXT_ROUND', winners: res.newWinners });
  }
  roundFull(): boolean {
    const r = this.g.config.rounds[this.g.currentRound];
    return this.g.winners.filter((w) => w.round === this.g.currentRound).length >= r.winnersWanted;
  }
  pending(): Winner[] {
    return this.g.winners.filter((w) => !w.revealed);
  }
  revealAll() {
    const byRound = new Map<number, number[]>();
    for (const w of this.pending()) byRound.set(w.round, [...(byRound.get(w.round) ?? []), w.cardNo]);
    for (const [round, cardNos] of byRound) this.act({ type: 'REVEAL', round, cardNos });
  }
  /**
   * Play the current game until it finishes by itself (series) or the balls run out, advancing rounds
   * when full. `step` runs after every batch (for checks / forfeits).
   */
  playGame(k: number, step?: (h: Host) => void) {
    let guard = 0;
    const done = () => this.g.status === 'finished';
    while (!done() && guard++ < 500) {
      if (this.draw(k).length === 0) break;
      step?.(this);
      if (done()) break;
      const last = this.g.currentRound === this.g.config.rounds.length - 1;
      if (last && this.roundFull() && !this.g.series) break;
      if (this.roundFull() && this.g.currentRound < this.g.config.rounds.length - 1) this.nextRound();
    }
  }
}
