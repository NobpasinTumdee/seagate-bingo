// Series mode, card eligibility, forfeits, multi-ball draws, winners export/import, draw animation plan.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { batchGrid, hddPlan, planDraw, runTimeline, timeline } from '../components/stage/drawSequence';
import { buildPublicState, drawTiming, animTiming } from '../state/publicState';
import { FROZEN, Host, rounds3 } from '../test/play';
import { getAllCards } from './cards';
import { blockedCards, blockedSet, eligibleCount, eligibleNextGame, parseCardList } from './eligibility';
import { gameReducer, lastBatch, type GameRecord } from './game';
import { pickBalls } from './host';
import { checkCard } from './verify';
import { CSV_BOM, prepareExclusionImport, T_WINNERS_TAMPERED, winnerEntries, winnersCsv, winnersFileName, winnersJson } from './winnersExport';

const byNo = (h: Host) => new Map(h.engine.cards.map((c) => [c.no, c]));
const live0 = { reveal: null, showCard: null, rulesOpen: false };

afterEach(() => {
  vi.useRealTimers();
});

describe('card eligibility', () => {
  it('excluded cards never become winners and are not counted as near-misses', () => {
    // learn who wins round 1 without exclusions
    const a = new Host({ seed: 'elig' });
    a.playGame(1);
    const firstWinners = a.g.winners.filter((w) => w.round === 0).map((w) => w.cardNo);
    expect(firstWinners.length).toBeGreaterThan(0);

    const b = new Host({ seed: 'elig' });
    b.act({ type: 'SET_EXCLUSIONS', add: firstWinners.map((cardNo) => ({ cardNo, source: 'manual', reason: 'test', time: 0 })), remove: [] });
    expect(eligibleCount(b.g)).toEqual({ eligible: 200 - firstWinners.length, total: 200 });
    const bl = blockedSet(b.g);
    b.playGame(1, (h) => {
      for (const w of h.g.winners) expect(bl.has(w.cardNo), `excluded #${w.cardNo} won`).toBe(false);
      // near-miss counts consider only cards that can win
      const r = h.g.currentRound;
      const res = h.engine.evaluate(h.g.draws, r, h.g.winners, bl);
      const excl = h.engine.excluded(r, h.g.winners);
      let one = 0;
      for (const c of h.engine.cards) {
        if (bl.has(c.no) || excl.has(c.no)) continue;
        if (h.engine.cardStatus(c.no, h.g.draws, r).missing === 1) one++;
      }
      expect(res.oneAway).toBe(one);
    });
    // exclusions cannot change once the game has started
    const before = b.g;
    expect(b.act({ type: 'SET_EXCLUSIONS', add: [{ cardNo: 5, source: 'manual', reason: 'x', time: 0 }], remove: [] })).toBe(before);
  });

  it('the card checker still finds every card and shows its status', () => {
    const h = new Host({ seed: 'checker', series: 3 });
    h.act({ type: 'SET_EXCLUSIONS', add: [{ cardNo: 7, source: 'import', reason: 'ได้รางวัลแล้ว', time: 0 }], remove: [] });
    h.playGame(2);
    h.revealAll();
    const won = h.g.winners.find((w) => w.round === 1)!;
    h.act({ type: 'NEXT_GAME' });
    const r1 = checkCard(h.g, h.engine, won.cardNo, '');
    expect(r1.status).toBe('blocked');
    expect(r1.blocked).toMatchObject({ status: 'won', game: 1, round: 1, roundName: 'รอบที่ 2' });
    expect(r1.card).toBeDefined();
    const r2 = checkCard(h.g, h.engine, 7, '');
    expect(r2.blocked).toMatchObject({ status: 'excluded', source: 'import' });
    // a wrong code is still caught first
    expect(checkCard(h.g, h.engine, 7, 'ZZZZ').status).toBe('forged');
    // card numbers outside the set are still "not found"
    expect(checkCard(h.g, h.engine, 999, '').status).toBe('notFound');
  });

  it('card statuses never touch the cards or the set code', () => {
    const h = new Host({ seed: 'frozen', series: 2 });
    const cards = JSON.stringify(h.engine.cards);
    const code = h.g.frozen!.setCode;
    h.act({ type: 'SET_EXCLUSIONS', add: [{ cardNo: 3, source: 'manual', reason: '', time: 0 }], remove: [] });
    h.playGame(3);
    h.act({ type: 'NEXT_GAME' });
    expect(h.g.frozen!.setCode).toBe(code);
    expect(JSON.stringify(getAllCards(h.g.config, h.g.seed!, h.g.attempts))).toBe(cards);
  });

  it('parses card lists and ranges', () => {
    expect(parseCardList('12, 45, 100-103', 1, 200)).toEqual([12, 45, 100, 101, 102, 103]);
    expect(parseCardList('#5 #3 7 - 8', 1, 200)).toEqual([3, 5, 7, 8]);
    expect(() => parseCardList('12, abc', 1, 200)).toThrow(/abc/);
    expect(() => parseCardList('0', 1, 200)).toThrow(/1–200/);
  });
});

describe('series: one card set, several games', () => {
  it('a scripted 3-game series with 200 cards: earlier winners never win again', () => {
    const h = new Host({ seed: 'series-200', series: 3 });
    expect(h.g.series).toMatchObject({ planned: 3, index: 0 });
    const wonBefore = new Set<number>();
    let seriesForfeit = -1;
    let gameForfeit = -1;
    for (let game = 1; game <= 3; game++) {
      const blocked = blockedSet(h.g);
      for (const no of wonBefore) expect(blocked.has(no)).toBe(true);
      if (game === 2) {
        expect(blocked.has(seriesForfeit)).toBe(true);
        expect(blocked.has(gameForfeit)).toBe(false); // game-only forfeit: eligible again
      }
      h.playGame(3, (x) => {
        for (const w of x.g.winners) expect(wonBefore.has(w.cardNo), `game ${game}: #${w.cardNo} won before`).toBe(false);
        if (game === 1 && x.g.currentRound === 0) {
          const w = x.g.winners.find((y) => y.round === 0);
          if (w && seriesForfeit < 0) {
            seriesForfeit = w.cardNo;
            x.forfeit(w, 'สละให้ผู้อื่น', true, 'series');
          } else if (w && gameForfeit < 0 && w.cardNo !== seriesForfeit) {
            gameForfeit = w.cardNo;
            x.forfeit(w, 'ไม่อยู่ในงาน', false, 'game');
          }
        }
      });
      expect(h.g.status).toBe('finished');
      expect(h.g.finishedBy).toBe('quota');
      // every round's quota is filled by winners that did not forfeit
      h.g.config.rounds.forEach((r, i) => expect(h.g.winners.filter((w) => w.round === i).length).toBeGreaterThanOrEqual(r.winnersWanted));
      h.revealAll();
      for (const w of h.g.winners) wonBefore.add(w.cardNo);
      if (game < 3) {
        const next = eligibleNextGame(h.g);
        h.act({ type: 'NEXT_GAME' });
        expect(h.g.series!.index).toBe(game);
        expect(h.g.draws).toEqual([]);
        expect(h.g.winners).toEqual([]);
        expect(h.g.status).toBe('ready');
        expect(eligibleCount(h.g)).toEqual(next);
      }
    }
    expect(seriesForfeit).toBeGreaterThan(0);
    expect(gameForfeit).toBeGreaterThan(0);
    expect(h.g.series!.games.map((a) => a.no)).toEqual([1, 2]);
    // the series forfeit never won in games 2-3
    for (const a of h.g.series!.games.slice(1)) expect(a.winners.some((w) => w.cardNo === seriesForfeit)).toBe(false);
    expect(h.g.winners.some((w) => w.cardNo === seriesForfeit)).toBe(false);
  });

  it('"next game" can be undone only before the first ball; undo never crosses a game boundary', () => {
    const h = new Host({ seed: 'undo-next', series: 3 });
    h.playGame(2);
    h.revealAll();
    const finished = h.g;
    h.act({ type: 'NEXT_GAME' });
    expect(h.act({ type: 'UNDO' })).toBe(h.g); // Ctrl+Z at the boundary: nothing
    h.act({ type: 'UNDO_NEXT_GAME' });
    expect(h.g.series!.index).toBe(0);
    expect(h.g.status).toBe('finished');
    expect(h.g.draws).toEqual(finished.draws);
    expect(h.g.winners).toEqual(finished.winners);
    h.act({ type: 'NEXT_GAME' });
    h.draw(1);
    const g = h.g;
    expect(h.act({ type: 'UNDO_NEXT_GAME' })).toBe(g);
    h.act({ type: 'UNDO' }); // takes back the ball of game 2 only
    expect(h.g.series!.index).toBe(1);
    expect(h.g.draws).toEqual([]);
  });

  it('rounds of a later game are copied and editable until its first ball', () => {
    const h = new Host({ seed: 'rounds', series: 2 });
    expect(h.act({ type: 'SET_ROUNDS', rounds: [] })).toBe(h.g); // not for game 1
    h.playGame(2);
    h.act({ type: 'NEXT_GAME' });
    expect(h.g.config.rounds).toEqual(rounds3());
    const edited = [{ id: 'z', name: 'รอบพิเศษ', prize: 'รถ', winnersWanted: 1, patternIds: ['blackout'] }];
    h.act({ type: 'SET_ROUNDS', rounds: edited });
    expect(h.g.config.rounds).toEqual(edited);
    h.draw(1);
    const g = h.g;
    expect(h.act({ type: 'SET_ROUNDS', rounds: rounds3() })).toBe(g);
    // game 1 keeps its own rounds in the archive
    expect(h.g.series!.games[0].rounds).toEqual(rounds3());
  });

  it('the planned count is not a hard limit: "add game" extends it', () => {
    const h = new Host({ seed: 'extend', series: 1 });
    h.playGame(3);
    const g = h.g;
    expect(h.act({ type: 'NEXT_GAME' })).toBe(g); // needs explicit confirmation
    h.act({ type: 'NEXT_GAME', extend: true });
    expect(h.g.series).toMatchObject({ planned: 2, index: 1 });
    h.act({ type: 'UNDO_NEXT_GAME' });
    expect(h.g.series).toMatchObject({ planned: 1, index: 0 });
  });

  it('a game ended by the host ("จบเกมนี้") also allows next game', () => {
    const h = new Host({ seed: 'host-end', series: 3 });
    h.draw(5);
    h.act({ type: 'END_GAME' });
    expect(h.g).toMatchObject({ status: 'finished', finishedBy: 'host' });
    expect(h.act({ type: 'UNDO' })).toBe(h.g);
    h.act({ type: 'NEXT_GAME' });
    expect(h.g.series!.index).toBe(1);
  });

  it('room mode can switch until the first ball (printed cards untouched)', () => {
    const h = new Host({ seed: 'room' });
    h.act({ type: 'SET_ROOM_MODE', mode: 'series', planned: 3 });
    expect(h.g.series!.planned).toBe(3);
    h.act({ type: 'SET_ROOM_MODE', mode: 'single', planned: 3 });
    expect(h.g.series).toBeNull();
    h.act({ type: 'SET_ROOM_MODE', mode: 'series', planned: 99 });
    expect(h.g.series!.planned).toBe(10);
    h.draw(1);
    const g = h.g;
    expect(h.act({ type: 'SET_ROOM_MODE', mode: 'single', planned: 1 })).toBe(g);
  });

  it('single-game rooms never finish by themselves (unchanged behaviour)', () => {
    const h = new Host({ seed: 'single' });
    h.playGame(1);
    expect(h.g.status).toBe('playing');
    expect(h.g.finishedBy).toBeUndefined();
  });

  it('"play again with the same cards" can carry winners over as exclusions', () => {
    const h = new Host({ seed: 'carry' });
    h.playGame(2);
    const winners = h.g.winners.map((w) => w.cardNo);
    h.act({ type: 'END_GAME' });
    const plain = gameReducer(h.g, { type: 'RESTART_SAME_CARDS', now: 1 });
    expect(plain.exclusions).toEqual([]);
    h.act({ type: 'RESTART_SAME_CARDS', carryWinners: true });
    expect(h.g.draws).toEqual([]);
    expect(h.g.exclusions!.map((e) => e.cardNo).sort()).toEqual([...new Set(winners)].sort());
    expect(h.g.exclusions!.every((e) => e.source === 'carryover')).toBe(true);
  });
});

describe('forfeit', () => {
  function firstWin(seed: string, rounds = [{ id: 'a', name: 'R1', prize: 'P1', winnersWanted: 1, patternIds: ['anyLine'] }, { id: 'b', name: 'R2', prize: 'P2', winnersWanted: 1, patternIds: ['blackout'] }]) {
    const h = new Host({ seed, rounds, series: 2 });
    while (h.g.winners.length === 0) h.draw(1);
    return h;
  }

  it('does not count toward the quota; the card cannot win again in this game', () => {
    const h = firstWin('ff-quota');
    const w = h.g.winners[0];
    h.forfeit(w);
    expect(h.g.winners.some((x) => x.cardNo === w.cardNo)).toBe(false);
    expect(h.g.forfeits).toHaveLength(1);
    expect(blockedCards(h.g).get(w.cardNo)).toMatchObject({ status: 'forfeited', current: true });
    // the game continues until the quota is filled by another card
    let guard = 0;
    while (!h.roundFull() && guard++ < 100) h.draw(1);
    expect(h.g.winners.filter((x) => x.round === 0).length).toBe(1);
    expect(h.g.winners[0].cardNo).not.toBe(w.cardNo);
    h.nextRound();
    h.playGame(1);
    expect(h.g.winners.some((x) => x.cardNo === w.cardNo)).toBe(false);
  });

  it('a freed slot is filled at once by cards that already complete the round', () => {
    const h = firstWin('ff-replace');
    for (let i = 0; i < 12; i++) h.draw(1); // more cards complete the line meanwhile (quota full: not recorded)
    const w = h.g.winners[0];
    const expected = h.engine.evaluate(h.g.draws, 0, [], new Set([...blockedSet(h.g), w.cardNo])).newWinners;
    expect(expected.length).toBeGreaterThan(0);
    h.forfeit(w);
    expect(h.g.winners.map((x) => x.cardNo).sort()).toEqual(expected.slice().sort());
    expect(h.g.forfeits![0].replacements.sort()).toEqual(expected.slice().sort());
    // undo forfeit (before the next ball): the card is a pending winner again, replacements withdrawn
    h.act({ type: 'UNDO_FORFEIT', round: 0, cardNo: w.cardNo });
    expect(h.g.winners).toEqual([{ ...w, revealed: false }]);
    expect(h.g.forfeits).toEqual([]);
  });

  it('"undo forfeit" is available only until the next ball', () => {
    const h = firstWin('ff-undo');
    const w = h.g.winners[0];
    h.forfeit(w);
    h.draw(1);
    const g = h.g;
    expect(h.act({ type: 'UNDO_FORFEIT', round: 0, cardNo: w.cardNo })).toBe(g);
  });

  it('undoing a draw rolls back winners and forfeits caused by that draw', () => {
    const h = firstWin('ff-draw-undo');
    const w = h.g.winners[0];
    h.forfeit(w);
    expect(h.g.forfeits).toHaveLength(1);
    h.act({ type: 'UNDO' });
    expect(h.g.winners).toEqual([]);
    expect(h.g.forfeits).toEqual([]);
    expect(blockedSet(h.g).has(w.cardNo)).toBe(false);
  });

  it('a series-scope forfeit after the game ended by quota reopens the game', () => {
    const h = new Host({ seed: 'ff-reopen', series: 2, rounds: [{ id: 'a', name: 'R1', prize: 'P', winnersWanted: 1, patternIds: ['anyLine'] }] });
    h.playGame(1);
    expect(h.g.status).toBe('finished');
    const w = h.g.winners[0];
    // freeing the slot: either a replacement fills it again (still finished) or the game reopens
    h.forfeit(w, '', true, 'series');
    if (h.g.winners.length) expect(h.g.status).toBe('finished');
    else expect(h.g.status).toBe('playing');
  });
});

describe('several balls per press', () => {
  it('k distinct balls, clamped to the balls left', () => {
    const h = new Host({ seed: 'batch' });
    const seen = new Set<number>();
    for (let i = 0; i < 7; i++) {
      const b = h.draw(10);
      expect(new Set(b).size).toBe(b.length);
      b.forEach((v) => {
        expect(seen.has(v)).toBe(false);
        seen.add(v);
      });
    }
    const total = h.g.config.poolMax - h.g.config.poolMin + 1;
    expect(h.g.draws.length).toBe(70);
    const left = total - 70;
    const last = pickBalls(h.g, 10, h.randInt);
    expect(last.length).toBe(Math.min(10, left));
    while (h.draw(10).length) {
      /* until empty */
    }
    expect(h.g.draws.length).toBe(total);
    expect(pickBalls(h.g, 3, h.randInt)).toEqual([]);
  });

  it('a batch is committed and undone atomically (the confirm lists its balls)', () => {
    const h = new Host({ seed: 'batch-undo' });
    h.draw(1);
    const before = h.g;
    const balls = h.draw(4);
    expect(lastBatch(h.g)).toEqual(balls);
    expect(h.g.drawBatches).toEqual([0, 1, 1, 1, 1]);
    expect(h.g.log.at(-1)!.detail).toContain(balls.join(', '));
    h.act({ type: 'UNDO' });
    expect(h.g.draws).toEqual(before.draws);
    expect(h.g.drawBatches).toEqual([0]);
    expect(h.g.winners).toEqual(before.winners);
  });

  it('all cards completing in one batch are simultaneous winners', () => {
    let found = 0;
    for (let s = 0; s < 40 && found < 3; s++) {
      const h = new Host({ seed: 'simul-' + s, cardCount: 400, rounds: [{ id: 'a', name: 'R1', prize: 'P', winnersWanted: 3, patternIds: ['anyLine'] }] });
      while (h.g.winners.length === 0 && h.draw(5).length) {
        /* draw */
      }
      const ws = h.g.winners;
      if (ws.length >= 2) {
        found++;
        expect(new Set(ws.map((w) => w.atDraw)).size).toBe(1);
        expect(ws[0].atDraw).toBe(h.g.draws.length);
        // exactly the cards complete after the whole batch
        expect(ws.map((w) => w.cardNo).sort()).toEqual(h.engine.evaluate(h.g.draws, 0, [], blockedSet(h.g)).newWinners.sort());
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  it('batch size 1 (the default) behaves exactly like before', () => {
    const a = new Host({ seed: 'one' });
    expect(a.g.settings.batchSize).toBe(1);
    const b = new Host({ seed: 'one' });
    for (let i = 0; i < 40; i++) {
      a.draw(1);
      // the original Control code path: one random ball, evaluate, DRAW
      const ball = pickBalls(b.g, 1, b.randInt)[0];
      const res = b.engine.evaluate([...b.g.draws, ball], b.g.currentRound, b.g.winners);
      b.act({ type: 'DRAW', ball, winners: res.newWinners });
    }
    expect({ ...a.g, id: '' }).toEqual({ ...b.g, id: '' });
    expect(a.g.drawBatches).toBeUndefined();
    // a one-ball DRAW_BATCH is the same draw
    const c = gameReducer(a.g, { type: 'DRAW_BATCH', balls: [pickBalls(a.g, 1, () => 0)[0]], winners: [], now: 5 });
    const d = gameReducer(a.g, { type: 'DRAW', ball: pickBalls(a.g, 1, () => 0)[0], winners: [], now: 5 });
    expect({ ...c, drawBatches: undefined }).toEqual(d);
  });

  it('rejects invalid batches', () => {
    const h = new Host({ seed: 'bad' });
    const g = h.g;
    expect(h.act({ type: 'DRAW_BATCH', balls: [3, 3], winners: [] })).toBe(g);
    expect(h.act({ type: 'DRAW_BATCH', balls: Array.from({ length: 11 }, (_, i) => i + 1), winners: [] })).toBe(g);
    expect(h.act({ type: 'DRAW_BATCH', balls: [0, 1], winners: [] })).toBe(g);
  });
});

describe('winners export / exclusions import', () => {
  function played() {
    const h = new Host({ seed: 'export', series: 2 });
    h.playGame(2, (x) => {
      const w = x.g.winners.find((y) => y.round === 0);
      if (w && !x.g.forfeits!.length) x.forfeit(w, 'สละให้ผู้อื่น, "คนถัดไป"', true, 'series');
      else if (w && x.g.forfeits!.length === 1 && w.cardNo !== x.g.forfeits![0].cardNo) x.forfeit(w, 'ไม่อยู่ในงาน', false, 'game');
    });
    h.revealAll();
    return h;
  }

  it('CSV has a BOM, Thai text, set code, check codes and one row per winner / forfeit', () => {
    const h = played();
    const entries = winnerEntries(h.g, byNo(h));
    const csv = winnersCsv(h.g, entries);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(Buffer.from(csv, 'utf8').subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    const lines = csv.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe('ชุดใบ,เกมที่,รอบ,รางวัล,เลขใบ,รหัสตรวจ,สถานะ,ลูกที่ (ตอนได้รางวัล),เวลา,หมายเหตุ');
    expect(lines.length).toBe(1 + h.g.winners.length + h.g.forfeits!.length);
    expect(csv).toContain('ได้รางวัล');
    expect(csv).toContain('สละสิทธิ์');
    expect(csv).toContain('"สละให้ผู้อื่น, ""คนถัดไป"" · ตัดออกจากเกมถัดไปด้วย"');
    const w = h.g.winners[0];
    const code = entries.find((e) => e.cardNo === w.cardNo)!.code;
    expect(code).toMatch(/^[A-Z0-9]{4}$/);
    expect(csv).toContain(`${FROZEN.setCode},1,`);
    expect(winnersFileName(h.g, 'csv')).toBe(`NewYearParty2027_${FROZEN.setCode}_เกม1_ผู้ชนะ.csv`);
  });

  it('JSON round trip: imported as exclusions on a fresh game with the same card set', async () => {
    const h = played();
    const json = await winnersJson(h.g, winnerEntries(h.g, byNo(h)), 123);
    const fresh = new Host({ seed: 'export' });
    const p = await prepareExclusionImport(json, fresh.g);
    const won = new Set(h.g.winners.map((w) => w.cardNo));
    const seriesFf = h.g.forfeits!.filter((f) => f.scope === 'series').map((f) => f.cardNo);
    const gameFf = h.g.forfeits!.filter((f) => f.scope === 'game').map((f) => f.cardNo);
    expect(p.add.map((e) => e.cardNo).sort()).toEqual([...new Set([...won, ...seriesFf])].sort());
    for (const no of gameFf) if (!won.has(no)) expect(p.skipped).toContain(no);
    expect(new Set(p.add.map((e) => e.cardNo)).size).toBe(p.add.length); // duplicates merged
    fresh.act({ type: 'SET_EXCLUSIONS', add: p.add, remove: [] });
    expect(eligibleCount(fresh.g).eligible).toBe(200 - p.add.length);
    // importing the same file again adds nothing
    const again = await prepareExclusionImport(json, fresh.g);
    expect(again.add).toEqual([]);
    expect(again.already.length).toBe(p.add.length);
    // removing an exclusion again
    fresh.act({ type: 'SET_EXCLUSIONS', add: [], remove: [p.add[0].cardNo] });
    expect(fresh.g.exclusions!.length).toBe(p.add.length - 1);
    expect(fresh.g.log.filter((l) => l.type === 'exclusion').length).toBe(2);
  });

  it('refuses a file from another card set, or an edited file', async () => {
    const h = played();
    const json = await winnersJson(h.g, winnerEntries(h.g, byNo(h)), 123);
    const other: GameRecord = { ...h.g, frozen: { ...FROZEN, setCode: 'OTHR-SET2' } };
    await expect(prepareExclusionImport(json, other)).rejects.toThrow(/TEST-SET1.*OTHR-SET2/);
    const obj = JSON.parse(json);
    obj.entries[0].cardNo = obj.entries[0].cardNo === 1 ? 2 : 1;
    await expect(prepareExclusionImport(JSON.stringify(obj), h.g)).rejects.toThrow(T_WINNERS_TAMPERED);
    const obj2 = JSON.parse(json);
    obj2.setCode = 'OTHR-SET2';
    await expect(prepareExclusionImport(JSON.stringify(obj2), other)).rejects.toThrow(T_WINNERS_TAMPERED);
    await expect(prepareExclusionImport('{"format":"nope"}', h.g)).rejects.toThrow(/ไม่ใช่ไฟล์รายชื่อผู้ชนะ/);
  });
});

describe('draw animation (presentation only)', () => {
  const ps = (h: Host) => buildPublicState(h.g, h.engine, live0);

  it('the result is committed before the animation; a reload never replays it', () => {
    const h = new Host({ seed: 'anim' });
    h.draw(1);
    const before = ps(h).draws;
    h.act({ type: 'SET_SETTINGS', patch: { batchSize: 3 } });
    const balls = h.draw(3);
    const after = ps(h);
    // the public state already holds the final draws (Control persisted them before animating)
    expect(after.draws).toEqual([...before, ...balls]);
    const plan = planDraw(before, after, false);
    expect(plan).toMatchObject({ kind: 'animate', values: balls, style: 'hdd' });
    // reload mid-animation: no previous state -> final state at once
    expect(planDraw(null, after, false)).toEqual({ kind: 'jump' });
    expect(planDraw(after.draws, after, false)).toEqual({ kind: 'same' });
    // undo is never animated
    h.act({ type: 'UNDO' });
    expect(planDraw(after.draws, ps(h), false)).toEqual({ kind: 'jump' });
    // two batches at once (missed a message): jump
    h.draw(2);
    h.draw(2);
    expect(planDraw(before, ps(h), false).kind).toBe('jump');
  });

  it('classic one-ball timing is exactly the original; HDD caps long batches', () => {
    for (const speed of ['fast', 'normal', 'max'] as const)
      for (const reduced of [false, true]) {
        const a = animTiming(speed, reduced);
        const d = drawTiming(speed, reduced, 1, 'classic');
        expect(d.reveals).toEqual([a.spin]);
        expect(d.total).toBe(a.total);
        const ev = timeline(d);
        expect(ev.map((e) => [e.type, e.at])).toEqual(a.fly ? [['reveal', a.spin], ['fly', a.spin + a.settle], ['done', a.spin + a.settle + a.fly]] : [['reveal', a.spin], ['done', a.spin + a.settle]]);
      }
    const n = drawTiming('normal', false, 1, 'hdd');
    expect(n.reveals[0]).toBe(3000);
    const ten = drawTiming('normal', false, 10, 'hdd');
    expect(ten.reveals.at(-1)!).toBeLessThanOrEqual(8000);
    expect(ten.reveals.every((x, i) => i === 0 || x > ten.reveals[i - 1])).toBe(true);
    expect(drawTiming('normal', false, 3, 'hdd').each).toBe(800);
  });

  it('reduced motion: a short fade, all balls at once, no flight', () => {
    const d = drawTiming('max', true, 5, 'hdd');
    expect(new Set(d.reveals).size).toBe(1);
    expect(d.fly).toBe(0);
    expect(timeline(d).some((e) => e.type === 'fly')).toBe(false);
    expect(d.total).toBeLessThan(1200);
  });

  it('runs every event in order and leaves no timer behind (completed or cancelled)', () => {
    vi.useFakeTimers();
    const d = drawTiming('normal', false, 4, 'hdd');
    const ev = timeline(d);
    const seen: string[] = [];
    runTimeline(ev, (e) => seen.push(e.type === 'reveal' ? 'reveal' + e.i : e.type));
    expect(vi.getTimerCount()).toBe(ev.length);
    vi.advanceTimersByTime(d.total);
    expect(seen).toEqual(['reveal0', 'reveal1', 'reveal2', 'reveal3', 'fly', 'done']);
    expect(vi.getTimerCount()).toBe(0);
    const cancel = runTimeline(ev, () => seen.push('late'));
    vi.advanceTimersByTime(d.reveals[0] + 1);
    cancel(); // unmount mid-animation
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(20000);
    expect(seen.filter((x) => x === 'late').length).toBe(1);
  });

  it('drive choreography stays inside the read time; batch grid fits without scrolling', () => {
    const d = drawTiming('normal', false, 6, 'hdd');
    const p = hddPlan(d, [5, 9, 12, 40, 41, 70]);
    for (const s of p.seeks) {
      expect(s.at).toBeGreaterThanOrEqual(0);
      expect(s.at + s.dur).toBeLessThanOrEqual(d.reveals.at(-1)!);
      expect(s.track).toBeGreaterThanOrEqual(0);
      expect(s.track).toBeLessThanOrEqual(1);
    }
    expect(p.streams.map((s) => s.to)).toEqual(d.reveals);
    for (let k = 1; k <= 10; k++) {
      const g = batchGrid(k, 620, 490);
      for (const q of g.pos) {
        expect(q.x - g.size / 2).toBeGreaterThanOrEqual(0);
        expect(q.x + g.size / 2).toBeLessThanOrEqual(620);
        expect(q.y - g.size / 2).toBeGreaterThanOrEqual(0);
        expect(q.y + g.size / 2).toBeLessThanOrEqual(490);
      }
    }
  });
});
