// Regression: the Display must never receive unrevealed winners (card numbers / codes), at any point.
import { describe, expect, it } from 'vitest';
import { buildAttemptMap, formatCardNo } from '../core/cards';
import { cardCode } from '../core/frozen';
import { defaultConfig, gameReducer, newGame, type GameAction, type GameRecord } from '../core/game';
import { maskCells } from '../core/patterns';
import { seededRng, shuffle } from '../core/rng';
import { allBalls } from '../core/symbols';
import { Engine } from '../core/winners';
import { buildPublicState, withoutTransient, type LiveState, type PublicCard, type PublicState } from './publicState';

const T = (a: GameAction, now = 1) => ({ ...a, now });

let lastEngine: Engine | null = null;
const engineOf = (_g: GameRecord) => lastEngine!;

function setup(): { g: GameRecord; engine: Engine } {
  const cfg = {
    ...defaultConfig(),
    cardCount: 600,
    rounds: [
      { id: 'a', name: 'R1', prize: 'P1', winnersWanted: 3, patternIds: ['anyLine'] },
      { id: 'b', name: 'R2', prize: 'P2', winnersWanted: 2, patternIds: ['x'] },
      { id: 'c', name: 'R3', prize: 'P3', winnersWanted: 1, patternIds: ['blackout'] },
    ],
  };
  let g = newGame(0, cfg);
  g = gameReducer(g, T({ type: 'GENERATE', seed: 'leak-test', attempts: buildAttemptMap(cfg, 'leak-test'), config: cfg, frozen: { generatorVersion: 2, setCode: 'TEST-SET1', origin: 'generated', verified: true, backupPending: false } }));
  lastEngine = new Engine(g.config, g.seed!, g.attempts);
  return { g, engine: lastEngine };
}

function card(engine: Engine, g: GameRecord, no: number, round: number): PublicCard {
  const st = engine.cardStatus(no, g.draws, round);
  return { no, cells: st.card!.cells, win: st.mask ? maskCells(st.mask) : [] };
}

/** Every card number the Display can see, with where it appears */
function visibleCards(ps: PublicState): { round: number | null; no: number }[] {
  const out: { round: number | null; no: number }[] = [];
  ps.hall.forEach((h) => h.cards.forEach((no) => out.push({ round: h.round, no })));
  ps.reveal?.cards.forEach((c) => out.push({ round: ps.reveal!.round, no: c.no }));
  if (ps.showCard) out.push({ round: null, no: ps.showCard.card.no });
  return out;
}

function assertNoLeak(g: GameRecord, ps: PublicState, where: string) {
  const json = JSON.stringify(ps);
  // no check code of ANY card ever goes to the Display
  for (const w of g.winners) expect(json, `${where}: code of #${w.cardNo}`).not.toContain(cardCode(g, { no: w.cardNo, cells: engineOf(g).cardByNo(w.cardNo)!.cells }));
  const hidden = g.winners.filter((w) => !w.revealed);
  for (const v of visibleCards(ps)) {
    const leak = hidden.find((w) => w.cardNo === v.no && (v.round === null || v.round === w.round));
    expect(leak, `${where}: unrevealed winner #${v.no} visible`).toBeUndefined();
  }
  for (const w of hidden) {
    expect(json, `${where}: formatted #${w.cardNo}`).not.toContain(formatCardNo(w.cardNo));
  }
}

describe('public state never leaks unrevealed winners', () => {
  it('holds through a full 3-round game, including mid-reveal and buggy live state', () => {
    let { g, engine } = setup();
    const order = shuffle(allBalls(g.config), seededRng('order'));
    let live: LiveState = { reveal: null, showCard: null, rulesOpen: false };
    let checks = 0;
    const rng = seededRng('host');

    const check = (where: string) => {
      // 1) the real live state
      assertNoLeak(g, buildPublicState(g, engine, live), where);
      // 2) a buggy/hostile live state that tries to push every winner (revealed or not) to the TV
      const all = g.winners.map((w) => card(engine, g, w.cardNo, w.round));
      const pending = g.winners.filter((w) => !w.revealed);
      const evil: LiveState = {
        reveal: all.length ? { seq: 1, round: g.currentRound, roundName: 'x', prize: 'y', cards: all } : null,
        showCard: pending.length ? { seq: 2, card: card(engine, g, pending[0].cardNo, pending[0].round), status: 'win', ok: true } : null,
        rulesOpen: false,
      };
      assertNoLeak(g, buildPublicState(g, engine, evil), where + ' (evil live)');
      checks += 2;
    };

    for (let d = 0; d < order.length && g.status !== 'finished'; d++) {
      const res = engine.evaluate([...g.draws, order[d]], g.currentRound, g.winners);
      g = gameReducer(g, T({ type: 'DRAW', ball: order[d], winners: res.newWinners }));
      // Control keeps a stale reveal overlay up across this draw sometimes (mid-reveal + new winners)
      if (rng() < 0.5) live = { ...live, reveal: null };
      check(`after draw ${d + 1}`);

      const pending = g.winners.filter((w) => w.round === g.currentRound && !w.revealed);
      // host sometimes waits ("Not yet"), sometimes reveals only some winners
      if (pending.length && rng() < 0.6) {
        const some = pending.slice(0, Math.max(1, Math.floor(pending.length * rng())));
        g = gameReducer(g, T({ type: 'REVEAL', round: g.currentRound, cardNos: some.map((w) => w.cardNo) }));
        live = { ...live, reveal: { seq: d, round: g.currentRound, roundName: 'r', prize: 'p', cards: some.map((w) => card(engine, g, w.cardNo, w.round)) } };
        check(`mid-reveal at draw ${d + 1}`);
      }
      const want = g.config.rounds[g.currentRound].winnersWanted;
      if (g.winners.filter((w) => w.round === g.currentRound).length >= want) {
        if (g.currentRound === g.config.rounds.length - 1) g = gameReducer(g, T({ type: 'END_GAME' }));
        else {
          const next = engine.evaluate(g.draws, g.currentRound + 1, g.winners);
          g = gameReducer(g, T({ type: 'NEXT_ROUND', winners: next.newWinners }));
          check(`round ${g.currentRound + 1} start`);
        }
      }
    }
    expect(g.winners.length).toBeGreaterThanOrEqual(6);
    expect(g.winners.some((w) => !w.revealed)).toBe(true); // we really tested hidden winners
    expect(checks).toBeGreaterThan(100);
  });

  it('a Control refresh mid-reveal yields a clean snapshot; stored state never carries overlays', () => {
    let { g, engine } = setup();
    const order = shuffle(allBalls(g.config), seededRng('o2'));
    for (let d = 0; g.winners.length === 0; d++) {
      const res = engine.evaluate([...g.draws, order[d]], 0, g.winners);
      g = gameReducer(g, T({ type: 'DRAW', ball: order[d], winners: res.newWinners }));
    }
    const nos = g.winners.map((w) => w.cardNo);
    g = gameReducer(g, T({ type: 'REVEAL', round: 0, cardNos: nos }));
    const mid = buildPublicState(g, engine, { reveal: { seq: 1, round: 0, roundName: 'r', prize: 'p', cards: nos.map((n) => card(engine, g, n, 0)) }, showCard: null, rulesOpen: true });
    expect(mid.reveal?.cards.length).toBe(nos.length);
    // after a refresh Control starts with empty live state -> Display drops the overlay, board shows
    const fresh = buildPublicState(g, engine, { reveal: null, showCard: null, rulesOpen: false });
    expect(fresh.reveal).toBeNull();
    expect(fresh.showCard).toBeNull();
    expect(fresh.draws).toEqual(mid.draws);
    expect(fresh.hall[0].cards.sort()).toEqual(nos.slice().sort()); // revealed winners stay in the hall
    // storage fallback copy never contains the overlay
    const stored = withoutTransient(mid);
    expect(stored.reveal).toBeNull();
    expect(stored.rulesOpen).toBe(false);
  });
});

describe('public state never leaks: series, batches, exclusions and forfeits', () => {
  it('holds over a 3-game series with batches; hidden forfeits never reach the TV, shown ones do', async () => {
    const { Host } = await import('../test/play');
    const h = new Host({ seed: 'leak-series', cardCount: 400, series: 3 });
    h.act({ type: 'SET_EXCLUSIONS', add: [1, 2, 3, 50].map((cardNo) => ({ cardNo, source: 'manual' as const, reason: 'x', time: 0 })), remove: [] });
    const rng = seededRng('leak-host');
    let live: LiveState = { reveal: null, showCard: null, rulesOpen: false };
    let checks = 0;
    let hiddenForfeits = 0;
    let shownForfeits = 0;
    /** hidden forfeits of the current game whose card was never revealed: never visible at any moment */
    let neverShown = new Set<number>();
    /** hidden forfeits of the current game (revealed before or not): gone from the TV after the forfeit */
    let hiddenNow = new Set<number>();
    const codeOf = (no: number) => cardCode(h.g, h.engine.cardByNo(no)!);

    const check = (where: string) => {
      const g = h.g;
      const pend = g.winners.filter((w) => !w.revealed);
      const evilCards = [...g.winners.map((w) => w.cardNo), ...(g.forfeits ?? []).map((f) => f.cardNo)];
      const evil: LiveState = {
        reveal: evilCards.length ? { seq: 1, round: g.currentRound, roundName: 'x', prize: 'y', cards: evilCards.map((no) => card(h.engine, g, no, g.currentRound)) } : null,
        showCard: evilCards.length ? { seq: 2, card: card(h.engine, g, evilCards[evilCards.length - 1], g.currentRound), status: 'win', ok: true } : null,
        rulesOpen: false,
        forfeit: (g.forfeits ?? []).length ? { seq: 3, cardNo: g.forfeits![g.forfeits!.length - 1].cardNo, roundName: 'r' } : null,
        transition: { seq: 4, game: 2, planned: 3, message: 'm' },
      };
      for (const [lv, tag] of [[live, ''], [evil, ' (evil live)']] as const) {
        const ps = buildPublicState(g, h.engine, lv);
        const json = JSON.stringify(ps);
        for (const w of g.winners) expect(json, `${where}${tag}: code of #${w.cardNo}`).not.toContain(codeOf(w.cardNo));
        for (const w of pend) {
          expect(json, `${where}${tag}: pending #${w.cardNo}`).not.toContain(formatCardNo(w.cardNo));
          expect(ps.hall.some((x) => x.cards.includes(w.cardNo) && x.round === w.round), `${where}${tag}: pending in hall`).toBe(false);
        }
        for (const no of [...neverShown, ...hiddenNow]) expect(json, `${where}${tag}: hidden forfeit #${no}`).not.toContain(formatCardNo(no));
        for (const no of [...neverShown, ...hiddenNow]) {
          expect(ps.hall.some((x) => x.cards.includes(no) || x.forfeited?.includes(no))).toBe(false);
          expect(ps.forfeit?.cardNo).not.toBe(no);
          expect(ps.showCard?.card.no).not.toBe(no);
          expect(ps.reveal?.cards.some((c) => c.no === no) ?? false).toBe(false);
        }
        // a game that ended by itself is not announced while winners are still hidden
        if (pend.length && g.finishedBy === 'quota') expect(ps.finished).toBe(false);
        checks++;
      }
    };

    for (let game = 1; game <= 3; game++) {
      h.act({ type: 'SET_SETTINGS', patch: { batchSize: game } });
      neverShown = new Set();
      hiddenNow = new Set();
      h.playGame(game, (x) => {
        if (rng() < 0.5) live = { ...live, reveal: null };
        check(`game ${game} draw ${x.g.draws.length}`);
        const pending = x.g.winners.filter((w) => w.round === x.g.currentRound && !w.revealed);
        for (const w of pending) {
          const roll = rng();
          if (roll < 0.25) {
            // hidden forfeit before reveal
            x.forfeit(w, 'ไม่อยู่ในงาน', false, rng() < 0.5 ? 'series' : 'game');
            neverShown.add(w.cardNo);
            hiddenForfeits++;
            check(`hidden forfeit #${w.cardNo}`);
          } else if (roll < 0.45) {
            x.act({ type: 'REVEAL', round: w.round, cardNos: [w.cardNo] });
            live = { ...live, reveal: { seq: x.g.draws.length, round: w.round, roundName: 'r', prize: 'p', cards: [card(x.engine, x.g, w.cardNo, w.round)] } };
            check(`revealed #${w.cardNo}`);
            if (rng() < 0.5) {
              // revealed, then a hidden forfeit: silently disappears from the hall
              x.forfeit(x.g.winners.find((y) => y.cardNo === w.cardNo && y.round === w.round)!, '', false, 'game');
              hiddenNow.add(w.cardNo);
              hiddenForfeits++;
              live = { ...live, reveal: null };
              check(`revealed then hidden forfeit #${w.cardNo}`);
            }
          } else if (roll < 0.6) {
            // shown forfeit: the TV gets the overlay and the hall keeps it with a tag
            x.forfeit(w, 'สละให้ผู้อื่น', true, 'game');
            live = { ...live, forfeit: { seq: Date.now(), cardNo: w.cardNo, roundName: 'r' } };
            const ps = buildPublicState(x.g, x.engine, live);
            expect(ps.forfeit?.cardNo).toBe(w.cardNo);
            expect(ps.hall.find((hh) => hh.round === w.round)?.forfeited).toContain(w.cardNo);
            shownForfeits++;
            check(`shown forfeit #${w.cardNo}`);
          }
        }
      });
      x_reveal(h);
      check(`game ${game} end`);
      if (game < 3) {
        h.act({ type: 'NEXT_GAME' });
        live = { reveal: null, showCard: null, rulesOpen: false, transition: { seq: game, game: game + 1, planned: 3, message: 'เริ่มเกมใหม่' } };
        const ps = buildPublicState(h.g, h.engine, live);
        expect(ps.series).toEqual({ game: game + 1, planned: 3 });
        expect(ps.hall).toEqual([]);
        expect(ps.transition?.game).toBe(game + 1);
        check(`game ${game + 1} start`);
      }
    }
    expect(hiddenForfeits).toBeGreaterThan(0);
    expect(shownForfeits).toBeGreaterThan(0);
    expect(checks).toBeGreaterThan(100);
    // storage fallback copy never carries the new overlays either
    const stored = withoutTransient(buildPublicState(h.g, h.engine, { reveal: null, showCard: null, rulesOpen: false, forfeit: { seq: 1, cardNo: 1, roundName: '' }, transition: { seq: 1, game: 1, planned: 1, message: '' } }));
    expect(stored.forfeit).toBeNull();
    expect(stored.transition).toBeNull();
  });
});

function x_reveal(h: { g: GameRecord; act: (a: GameAction) => GameRecord }) {
  const byRound = new Map<number, number[]>();
  for (const w of h.g.winners.filter((x) => !x.revealed)) byRound.set(w.round, [...(byRound.get(w.round) ?? []), w.cardNo]);
  for (const [round, cardNos] of byRound) h.act({ type: 'REVEAL', round, cardNos });
}
