// The ONLY data the audience Display receives. Never put unrevealed winners here.
import { blockedSet } from '../core/eligibility';
import { batchIds, gameNo, lastBatch, type AnimSpeed, type DrawAnimStyle, type GameRecord } from '../core/game';
import { compileRound, previewGrid } from '../core/patterns';
import { ballSpeech } from '../core/symbols';
import type { SymbolCfg } from '../components/Ball';
import type { Engine } from '../core/winners';

export type PublicCard = { no: number; cells: number[]; win: number[] };

export type RevealPayload = {
  seq: number;
  round: number;
  roundName: string;
  prize: string;
  cards: PublicCard[];
};

export type ShowCardPayload = { seq: number; card: PublicCard; status: string; ok: boolean };

/** "ใบ #0123 สละสิทธิ์" overlay (only for forfeits the host chose to show) */
export type ForfeitPayload = { seq: number; cardNo: number; roundName: string };
/** Series: short screen between games */
export type TransitionPayload = { seq: number; game: number; planned: number; message: string };

export type LiveState = {
  reveal: RevealPayload | null;
  showCard: ShowCardPayload | null;
  rulesOpen: boolean;
  forfeit?: ForfeitPayload | null;
  transition?: TransitionPayload | null;
};

export type PublicState = {
  v: 1;
  gameId: string;
  sentAt: number;
  themeId: string;
  eventName: string;
  eventLogo?: string;
  eventDate?: string;
  sym: SymbolCfg;
  rounds: { name: string; prize: string; patternName: string; cells: boolean[] }[];
  currentRound: number;
  draws: number[];
  /** speech text for the most recent ball (voice call-out) */
  lastSpeech: string;
  paused: boolean;
  finished: boolean;
  oneAway: number;
  twoAway: number;
  hall: { round: number; roundName: string; prize: string; cards: number[]; complete: boolean; forfeited?: number[] }[];
  rules: string;
  settings: { sound: boolean; volume: number; voice: boolean; speed: AnimSpeed; drawAnim?: DrawAnimStyle };
  /** series rooms only: "เกมที่ 2 / 3" */
  series?: { game: number; planned: number };
  /** batch id per draw (only when balls were drawn in batches) */
  batchIds?: number[];
  /** speech text for every ball of the latest batch, in order */
  batchSpeech?: string[];
} & LiveState;

/**
 * Defense in depth: whatever Control passes as live state, never let an unrevealed winner through.
 * - reveal: only cards whose winner entry for that round is already flagged `revealed`
 * - showCard: dropped entirely if the card is an unrevealed winner of any round
 */
export function sanitizeLive(g: GameRecord, live: LiveState): LiveState {
  const revealedKey = new Set(g.winners.filter((w) => w.revealed).map((w) => w.round + ':' + w.cardNo));
  const hiddenCards = new Set(g.winners.filter((w) => !w.revealed).map((w) => w.cardNo));
  // a forfeit the host chose NOT to show: its card number never reaches the TV
  for (const f of g.forfeits ?? []) if (!f.shownOnScreen) hiddenCards.add(f.cardNo);
  let reveal = live.reveal;
  if (reveal) {
    const cards = reveal.cards.filter((c) => revealedKey.has(reveal!.round + ':' + c.no));
    reveal = cards.length ? { ...reveal, cards } : null;
  }
  const showCard = live.showCard && hiddenCards.has(live.showCard.card.no) ? null : live.showCard;
  const out: LiveState = { reveal, showCard, rulesOpen: live.rulesOpen };
  const fp = live.forfeit;
  if (fp && (g.forfeits ?? []).some((f) => f.cardNo === fp.cardNo && f.shownOnScreen)) out.forfeit = { seq: fp.seq, cardNo: fp.cardNo, roundName: fp.roundName };
  if (live.transition && g.series) out.transition = live.transition;
  return out;
}

/** Transient overlays are never persisted / replayed from storage */
export function withoutTransient(ps: PublicState): PublicState {
  return { ...ps, reveal: null, showCard: null, rulesOpen: false, forfeit: null, transition: null };
}

export function buildPublicState(g: GameRecord, engine: Engine | null, rawLive: LiveState): PublicState {
  const cfg = g.config;
  const live = sanitizeLive(g, rawLive);
  const blocked = blockedSet(g);
  const away = engine ? engine.evaluate(g.draws, g.currentRound, g.winners, blocked) : { oneAway: 0, twoAway: 0 };
  const shownForfeits = (g.forfeits ?? []).filter((f) => f.shownOnScreen);
  // a series game that ended by itself is only shown as over once every winner has been revealed
  const finished = g.status === 'finished' && !(g.finishedBy === 'quota' && g.winners.some((w) => !w.revealed));
  const roundComplete = (r: number) => g.winners.filter((w) => w.round === r).length >= (cfg.rounds[r]?.winnersWanted ?? 1);
  return {
    v: 1,
    gameId: g.id,
    sentAt: Date.now(),
    themeId: g.settings.themeId,
    eventName: cfg.eventName,
    eventLogo: cfg.eventLogo,
    eventDate: cfg.eventDate,
    sym: {
      mode: cfg.mode,
      size: cfg.size,
      poolMin: cfg.poolMin,
      poolMax: cfg.poolMax,
      columns: cfg.columns,
      items: cfg.items,
      freeCenter: cfg.freeCenter,
      eventLogo: cfg.eventLogo,
    },
    rounds: cfg.rounds.map((r) => {
      const p = compileRound(r.patternIds, cfg.size, cfg.customPatterns);
      return { name: r.name, prize: r.prize, patternName: p.name, cells: previewGrid(p, cfg.size) };
    }),
    currentRound: g.currentRound,
    draws: g.draws,
    lastSpeech: g.draws.length ? ballSpeech(cfg, g.draws[g.draws.length - 1]) : '',
    paused: g.paused,
    finished,
    // the count is public, the card numbers are not
    oneAway: roundComplete(g.currentRound) ? 0 : away.oneAway,
    twoAway: roundComplete(g.currentRound) ? 0 : away.twoAway,
    hall: cfg.rounds
      .map((r, i) => {
        const h: PublicState['hall'][number] = {
          round: i,
          roundName: r.name,
          prize: r.prize,
          cards: g.winners.filter((w) => w.round === i && w.revealed).map((w) => w.cardNo),
          complete: roundComplete(i),
        };
        const ff = shownForfeits.filter((f) => f.round === i).map((f) => f.cardNo);
        if (ff.length) h.forfeited = ff;
        return h;
      })
      .filter((h) => h.cards.length > 0 || (h.forfeited?.length ?? 0) > 0),
    rules: cfg.rules,
    settings: { sound: g.settings.sound, volume: g.settings.volume, voice: g.settings.voice, speed: g.settings.speed, drawAnim: g.settings.drawAnim },
    ...(g.series ? { series: { game: gameNo(g), planned: g.series.planned } } : {}),
    ...(g.drawBatches ? { batchIds: batchIds(g), batchSpeech: lastBatch(g).map((v) => ballSpeech(cfg, v)) } : {}),
    reveal: live.reveal,
    showCard: live.showCard,
    rulesOpen: live.rulesOpen,
    forfeit: live.forfeit ?? null,
    transition: live.transition ?? null,
  };
}

/**
 * Timing of a draw animation for a batch of k balls.
 * Classic style with one ball is exactly `animTiming` (the original slot spinner).
 * `reveals[i]` = ms after the start when ball i is shown.
 */
export function drawTiming(speed: AnimSpeed, reduced: boolean, k: number, style: DrawAnimStyle = 'classic') {
  const base = animTiming(speed, reduced);
  const n = Math.max(1, k);
  let first: number;
  let each: number;
  if (reduced) {
    first = base.spin;
    each = 0;
  } else {
    const f = speed === 'fast' ? 0.78 : speed === 'max' ? 1.33 : 1;
    first = style === 'hdd' ? Math.round(3000 * f) : base.spin;
    each = Math.round(800 * f);
    const cap = Math.round(8000 * f);
    if (n > 1 && first + (n - 1) * each > cap) each = Math.max(250, Math.floor((cap - first) / (n - 1)));
  }
  const reveals = Array.from({ length: n }, (_, i) => first + i * each);
  const read = reveals[n - 1];
  // same tail as the original timing (150 ms, or 200 ms with reduced motion)
  const tail = base.total - base.spin - base.settle - base.fly;
  return { first, each, reveals, settle: base.settle, fly: base.fly, total: read + base.settle + base.fly + tail };
}

export function animTiming(speed: AnimSpeed, reduced: boolean) {
  if (reduced) return { spin: 500, settle: 200, fly: 0, total: 900 };
  const spin = speed === 'fast' ? 2500 : speed === 'max' ? 4000 : 3200;
  const settle = 350;
  const fly = 750;
  return { spin, settle, fly, total: spin + settle + fly + 150 };
}

export function revealTiming(speed: AnimSpeed, reduced: boolean) {
  const k = reduced ? 0.35 : speed === 'fast' ? 0.7 : speed === 'max' ? 1.45 : 1;
  return { dim: 900 * k, roll: 2800 * k, boom: 1100 * k, card: 4200 * k };
}

export const prefersReducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
