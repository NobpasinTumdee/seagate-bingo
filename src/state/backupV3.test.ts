// Backup v3: a whole series (archived games, statuses, exclusions, batches, forfeits) moves to another
// machine intact; v2 files still import and play as single games.
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { bootMachine, bytes } from '../test/machine';

const assets = { '/assets/brand/event-logo.svg': bytes('<svg>logo</svg>') };

async function mods() {
  return {
    store: await import('./gameStore'),
    cardSet: await import('./cardSet'),
    backup: await import('./backupFile'),
    host: await import('../core/host'),
    elig: await import('../core/eligibility'),
    engine: await import('./engine'),
  };
}
type M = Awaited<ReturnType<typeof mods>>;

/** play with the real store + host actions (what Control does) */
async function press(m: M, k: number) {
  const g = m.store.getGame()!;
  const set = (await m.cardSet.ensureCardSet(g))!;
  const engine = m.engine.getEngine(g, set)!;
  let n = 0;
  const rand = (x: number) => (n = (n * 1103515245 + 12345) % 2147483648) % x;
  const balls = m.host.pickBalls(g, k, rand);
  m.store.dispatch(m.host.drawAction(g, engine, balls));
  return engine;
}

async function playToEnd(m: M, k: number) {
  for (let i = 0; i < 200 && m.store.getGame()!.status !== 'finished'; i++) {
    const engine = await press(m, k);
    const g = m.store.getGame()!;
    const full = g.winners.filter((w) => w.round === g.currentRound).length >= g.config.rounds[g.currentRound].winnersWanted;
    if (g.status !== 'finished' && full && g.currentRound < g.config.rounds.length - 1) {
      const res = engine.evaluate(g.draws, g.currentRound + 1, g.winners, m.elig.blockedSet(g));
      m.store.dispatch({ type: 'NEXT_ROUND', winners: res.newWinners });
    }
  }
}

describe('backup v3', () => {
  it('round-trips a series with statuses, exclusions, batches and forfeits to another machine', async () => {
    bootMachine(assets);
    const a = await mods();
    const g0 = a.store.createGame();
    a.store.dispatch({ type: 'UPDATE_CONFIG', patch: { cardCount: 200, eventName: 'ปาร์ตี้ปีใหม่' } });
    const res = await a.cardSet.generateNewSet(g0, a.store.getGame()!.config);
    a.store.dispatch({ type: 'GENERATE', ...res });
    a.store.dispatch({ type: 'SET_ROOM_MODE', mode: 'series', planned: 3 });
    a.store.dispatch({ type: 'SET_EXCLUSIONS', add: [{ cardNo: 9, source: 'manual', reason: 'บัตรเสีย', time: 0 }], remove: [] });
    a.store.dispatch({ type: 'SET_SETTINGS', patch: { batchSize: 3 } });
    // game 1 with a forfeit
    let engine = await press(a, 3);
    while (a.store.getGame()!.winners.length === 0) engine = await press(a, 3);
    const w = a.store.getGame()!.winners[0];
    a.store.dispatch(a.host.forfeitAction(a.store.getGame()!, engine, w, { reason: 'ไม่อยู่ในงาน', shownOnScreen: false, scope: 'series' }));
    await playToEnd(a, 3);
    expect(a.store.getGame()!.status).toBe('finished');
    a.store.dispatch({ type: 'NEXT_GAME' });
    await press(a, 2);
    const before = a.store.getGame()!;
    expect(before.series!.games).toHaveLength(1);
    expect(before.drawBatches!.length).toBe(before.draws.length);
    const file = await a.backup.buildBackupText(before);
    const parsed = JSON.parse(file);
    expect(parsed.version).toBe(3);

    bootMachine({});
    const b = await mods();
    const p = await b.backup.prepareImport(file);
    expect(p.backupVersion).toBe(3);
    expect(p.selfCheckOk).toBe(true);
    const imported = await b.backup.commitImport(p);
    const keys = ['series', 'forfeits', 'exclusions', 'drawBatches', 'draws', 'winners', 'currentRound', 'status', 'settings', 'config', 'frozen'] as const;
    for (const k of keys) expect(imported[k], k).toEqual(k === 'frozen' ? { ...before.frozen, backupPending: false } : before[k]);
    expect([...b.elig.blockedSet(imported)].sort()).toEqual([...a.elig.blockedSet(before)].sort());
    expect(b.elig.blockedSet(imported).has(w.cardNo)).toBe(true);
    expect(b.elig.blockedSet(imported).has(9)).toBe(true);
    // the imported room plays on: undo of game 2's batch stays inside game 2
    b.store.dispatch({ type: 'UNDO' });
    expect(b.store.getGame()!.draws).toEqual([]);
    expect(b.store.getGame()!.series!.index).toBe(1);
  });

  it('a v2 file (no series fields) still imports and plays as a single game', async () => {
    bootMachine(assets);
    const a = await mods();
    const g0 = a.store.createGame();
    a.store.dispatch({ type: 'UPDATE_CONFIG', patch: { cardCount: 30 } });
    const res = await a.cardSet.generateNewSet(g0, a.store.getGame()!.config);
    a.store.dispatch({ type: 'GENERATE', ...res });
    await press(a, 1);
    const obj = JSON.parse(await a.backup.buildBackupText(a.store.getGame()!));
    // what the previous release wrote: version 2, none of the new fields
    obj.version = 2;
    for (const k of ['forfeits', 'exclusions', 'drawBatches', 'series', 'finishedBy']) delete obj.game[k];
    obj.game.settings = { themeId: 'seagate', sound: true, volume: 0.8, voice: true, speed: 'normal', printStyle: 'color' };

    bootMachine({});
    const b = await mods();
    const p = await b.backup.prepareImport(JSON.stringify(obj));
    expect(p.backupVersion).toBe(2);
    const g = await b.backup.commitImport(p);
    expect(g.series ?? null).toBeNull();
    expect(g.forfeits).toEqual([]);
    expect(g.exclusions).toEqual([]);
    expect(g.settings.batchSize).toBe(1);
    expect(g.draws).toHaveLength(1);
    await press(b, 1);
    expect(b.store.getGame()!.draws).toHaveLength(2);
    expect(b.store.getGame()!.drawBatches).toBeUndefined();
  });

  it('refuses a backup whose status data is malformed', async () => {
    bootMachine(assets);
    const a = await mods();
    const g0 = a.store.createGame();
    a.store.dispatch({ type: 'UPDATE_CONFIG', patch: { cardCount: 10 } });
    const res = await a.cardSet.generateNewSet(g0, a.store.getGame()!.config);
    a.store.dispatch({ type: 'GENERATE', ...res });
    const obj = JSON.parse(await a.backup.buildBackupText(a.store.getGame()!));
    obj.game.exclusions = [{ cardNo: 'x' }];
    await expect(a.backup.prepareImport(JSON.stringify(obj))).rejects.toThrow(/เสียหาย/);
  });
});
