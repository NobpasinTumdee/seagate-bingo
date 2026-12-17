// Host decisions that turn a button press into a reducer action. Pure (randomness injected), so the
// tests drive exactly what Control does.
import { blockedSet } from './eligibility';
import { clampBatch, remainingBalls, type GameAction, type GameRecord } from './game';
import { secureRandomInt } from './rng';
import type { Winner } from './types';
import type { Engine } from './winners';

/** k distinct balls (clamped to the balls left), chosen at the moment of pressing */
export function pickBalls(g: GameRecord, k: number, randInt: (n: number) => number = secureRandomInt): number[] {
  const rem = remainingBalls(g);
  const n = Math.min(clampBatch(k), rem.length);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(rem.splice(randInt(rem.length), 1)[0]);
  return out;
}

/** The action for one press of "draw": winners are evaluated after the whole batch */
export function drawAction(g: GameRecord, engine: Engine, balls: number[]): GameAction {
  const res = engine.evaluate([...g.draws, ...balls], g.currentRound, g.winners, blockedSet(g));
  // one ball = exactly the original action
  return balls.length === 1 ? { type: 'DRAW', ball: balls[0], winners: res.newWinners } : { type: 'DRAW_BATCH', balls, winners: res.newWinners };
}

/** Forfeit a winner; a freed slot is filled right away by cards that already complete the round */
export function forfeitAction(g: GameRecord, engine: Engine, w: Winner, c: { reason: string; shownOnScreen: boolean; scope: 'game' | 'series' }): GameAction {
  const rest = g.winners.filter((x) => !(x.round === w.round && x.cardNo === w.cardNo));
  const bl = blockedSet(g);
  bl.add(w.cardNo);
  const winners = w.round === g.currentRound ? engine.evaluate(g.draws, g.currentRound, rest, bl).newWinners : [];
  return { type: 'FORFEIT', round: w.round, cardNo: w.cardNo, reason: c.reason, shownOnScreen: c.shownOnScreen, scope: c.scope, winners };
}
