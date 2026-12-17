// Game record + pure reducer. All state transitions go through `gameReducer`.
import type { FrozenMeta } from './frozen';
import { newId } from './rng';
import { DEFAULT_POOL } from './symbols';
import type { ArchivedGame, Exclusion, Forfeit, GameConfig, LogEntry, Round, SeriesState, Winner } from './types';

export const SCHEMA_VERSION = 2;

export type AnimSpeed = 'fast' | 'normal' | 'max';
export type DrawAnimStyle = 'hdd' | 'classic';

export const MAX_BATCH = 10;
export const MAX_SERIES_GAMES = 10;
export const DEFAULT_SERIES_MESSAGE = 'เริ่มเกมใหม่! ใช้ปากกาสีใหม่หรือเครื่องหมายใหม่ในการขีด · ใบที่ได้รางวัลแล้วจะไม่ได้รับรางวัลซ้ำ';

export type GameSettings = {
  themeId: string;
  sound: boolean;
  volume: number; // 0..1
  voice: boolean;
  speed: AnimSpeed;
  printStyle: 'color' | 'ink';
  /** balls per press of the draw button (1 = one ball, as before) */
  batchSize: number;
  /** draw animation on the TV */
  drawAnim: DrawAnimStyle;
};

export type GameStatus = 'setup' | 'ready' | 'playing' | 'finished';

export type GameRecord = {
  schemaVersion: number;
  id: string;
  createdAt: number;
  updatedAt: number;
  config: GameConfig;
  seed: string | null;
  attempts: Record<number, number>;
  locked: boolean;
  draws: number[];
  winners: Winner[];
  currentRound: number;
  paused: boolean;
  status: GameStatus;
  settings: GameSettings;
  log: LogEntry[];
  /** set when the cards were frozen (snapshot in IndexedDB). null/undefined = not generated or not migrated yet */
  frozen?: FrozenMeta | null;
  /** optional name shown in the Library only (e.g. "(นำเข้า)" suffix). Never printed. */
  label?: string;
  /** batch id of each draw (parallel to `draws`). Missing array / entry = a batch of one ball */
  drawBatches?: number[];
  /** winners of the current game who gave up the prize */
  forfeits?: Forfeit[];
  /** cards removed from play for this card set (imported / manual / carried over) */
  exclusions?: Exclusion[];
  /** set = series room (several games, one frozen card set). null/undefined = single game */
  series?: SeriesState | null;
  /** series only: how the current game ended ('quota' = every round's quota was filled) */
  finishedBy?: 'quota' | 'host';
};

export const DEFAULT_RULES = `กติกา BINGO — New Year Party 2027
1. ผู้เล่นทุกคนได้ใบบิงโกคนละ 1 ใบ ห้ามแก้ไขหรือถ่ายเอกสารใบ
2. เมื่อสัญลักษณ์ที่ออกตรงกับในใบ ให้ขีดหรือวงช่องนั้น
3. แต่ละรอบมีลายที่ต้องได้แสดงบนจอ ใครได้ครบลายให้ตะโกน "BINGO!" แล้วยกใบขึ้นทันที
4. ทีมงานจะตรวจเลขใบและรหัสตรวจในระบบ ใบที่รหัสไม่ตรงถือเป็นโมฆะ
5. หากมีผู้ชนะหลายใบในลูกเดียวกัน ให้ [ระบุวิธีตัดสิน เช่น แบ่งรางวัล / เป่ายิ้งฉุบ]
6. การตัดสินของทีมงานถือเป็นที่สิ้นสุด`;

export function defaultRounds(): Round[] {
  return [
    { id: newId('r'), name: 'รอบที่ 1', prize: 'รางวัลที่ 1', winnersWanted: 1, patternIds: ['anyLine'] },
    { id: newId('r'), name: 'รอบที่ 2', prize: 'รางวัลที่ 2', winnersWanted: 1, patternIds: ['x'] },
    { id: newId('r'), name: 'รอบที่ 3', prize: 'รางวัลใหญ่', winnersWanted: 1, patternIds: ['blackout'] },
  ];
}

export function defaultConfig(): GameConfig {
  return {
    eventName: 'New Year Party 2027',
    eventLogo: '/assets/brand/event-logo.svg',
    eventDate: '',
    size: 5,
    mode: 'number',
    symbolSetId: 'classic',
    columns: [],
    items: [],
    poolMin: 1,
    poolMax: DEFAULT_POOL[5],
    freeCenter: true,
    rounds: defaultRounds(),
    allowRepeatWinners: false,
    cardCount: 200,
    startNumber: 1,
    rules: DEFAULT_RULES,
    customPatterns: [],
  };
}

export function defaultSettings(): GameSettings {
  return { themeId: 'seagate', sound: true, volume: 0.8, voice: true, speed: 'normal', printStyle: 'color', batchSize: 1, drawAnim: 'hdd' };
}

export function newGame(now: number, config?: GameConfig): GameRecord {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: newId('g'),
    createdAt: now,
    updatedAt: now,
    config: config ?? defaultConfig(),
    seed: null,
    attempts: {},
    locked: false,
    draws: [],
    winners: [],
    currentRound: 0,
    paused: false,
    status: 'setup',
    settings: defaultSettings(),
    log: [],
    forfeits: [],
    exclusions: [],
  };
}

/** Migrate any older record shape to the current schema */
export function migrateGame(raw: unknown): GameRecord {
  const g = raw as Partial<GameRecord> & { schemaVersion?: number };
  if (!g || typeof g !== 'object' || !g.config) throw new Error('invalid game record');
  const base = newGame(g.createdAt ?? 0);
  // A frozen config is the truth for printed cards: never fill it with today's defaults.
  const config = g.frozen ? { ...g.config } : { ...defaultConfig(), ...g.config };
  const out: GameRecord = {
    ...base,
    ...g,
    config,
    settings: { ...defaultSettings(), ...(g.settings ?? {}) },
    log: g.log ?? [],
    winners: g.winners ?? [],
    draws: g.draws ?? [],
    attempts: g.attempts ?? {},
    schemaVersion: SCHEMA_VERSION,
  } as GameRecord;
  // v1 -> v2: `columns`/`items` snapshots and customPatterns were added
  out.config.columns = out.config.columns ?? [];
  out.config.items = out.config.items ?? [];
  out.config.customPatterns = out.config.customPatterns ?? [];
  // series / forfeit / exclusion fields were added later: old records have none
  out.forfeits = out.forfeits ?? [];
  out.exclusions = out.exclusions ?? [];
  out.settings.batchSize = clampBatch(out.settings.batchSize);
  if (out.settings.drawAnim !== 'classic') out.settings.drawAnim = 'hdd';
  return out;
}

export const clampBatch = (n: unknown) => Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(n) || 1)));

export type GameAction =
  | { type: 'UPDATE_CONFIG'; patch: Partial<GameConfig> }
  | { type: 'GENERATE'; seed: string; attempts: Record<number, number>; config: GameConfig; frozen: FrozenMeta }
  /** attach a snapshot's metadata to an already generated game (migration / repair) */
  | { type: 'FREEZE'; config: GameConfig; frozen: FrozenMeta; note: string }
  /** carryWinners: every winner so far becomes an exclusion (cannot win again) */
  | { type: 'RESTART_SAME_CARDS'; carryWinners?: boolean }
  | { type: 'BACKUP_DONE' }
  | { type: 'DRAW'; ball: number; winners: number[] }
  /** several balls committed at once; winners are evaluated after the whole batch */
  | { type: 'DRAW_BATCH'; balls: number[]; winners: number[] }
  | { type: 'FORFEIT'; round: number; cardNo: number; reason: string; shownOnScreen: boolean; scope: 'game' | 'series'; winners: number[] }
  | { type: 'UNDO_FORFEIT'; round: number; cardNo: number }
  | { type: 'SET_EXCLUSIONS'; add: Exclusion[]; remove: number[]; note?: string }
  | { type: 'SET_ROOM_MODE'; mode: 'single' | 'series'; planned: number }
  | { type: 'SET_SERIES_MESSAGE'; message: string }
  | { type: 'SET_ROUNDS'; rounds: Round[] }
  /** archive the finished game of a series and start the next one (extend = beyond the planned count) */
  | { type: 'NEXT_GAME'; extend?: boolean }
  | { type: 'UNDO_NEXT_GAME' }
  | { type: 'UNDO' }
  | { type: 'NEXT_ROUND'; winners: number[] }
  | { type: 'ADD_WINNERS'; winners: number[] }
  | { type: 'REVEAL'; round: number; cardNos: number[] }
  | { type: 'SET_PAUSED'; paused: boolean }
  | { type: 'SET_SETTINGS'; patch: Partial<GameSettings> }
  | { type: 'END_GAME' }
  | { type: 'LOG'; logType: string; detail: string };

export type Timed<A> = A & { now: number };

function log(g: GameRecord, now: number, type: string, detail: string): LogEntry[] {
  const entries = [...g.log, { t: now, type, detail }];
  return entries.length > 2000 ? entries.slice(-2000) : entries;
}

export function canDraw(g: GameRecord): { ok: boolean; reason?: string } {
  if (!g.locked || !g.seed) return { ok: false, reason: 'ยังไม่ได้สร้างใบบิงโก' };
  if (g.status === 'finished') return { ok: false, reason: 'เกมจบแล้ว' };
  if (g.paused) return { ok: false, reason: 'เกมหยุดชั่วคราวอยู่' };
  const total = g.config.poolMax - g.config.poolMin + 1;
  if (g.draws.length >= total) return { ok: false, reason: 'ลูกหมดแล้ว' };
  return { ok: true };
}

export function remainingBalls(g: GameRecord): number[] {
  const drawn = new Set(g.draws);
  const out: number[] = [];
  for (let v = g.config.poolMin; v <= g.config.poolMax; v++) if (!drawn.has(v)) out.push(v);
  return out;
}

/** Batch id of every draw (missing entries = their own batch) */
export function batchIds(g: { draws: number[]; drawBatches?: number[] }): number[] {
  return g.draws.map((_, i) => g.drawBatches?.[i] ?? i);
}

/** The draws of the most recent batch (one ball for records without batches) */
export function lastBatch(g: { draws: number[]; drawBatches?: number[] }): number[] {
  const ids = batchIds(g);
  if (!ids.length) return [];
  const last = ids[ids.length - 1];
  let i = ids.length - 1;
  while (i > 0 && ids[i - 1] === last) i--;
  return g.draws.slice(i);
}

export const gameNo = (g: GameRecord) => (g.series ? g.series.index + 1 : 1);

function roundFilled(g: GameRecord, r: number): boolean {
  return g.winners.filter((w) => w.round === r).length >= (g.config.rounds[r]?.winnersWanted ?? 1);
}

/** Series: every round's quota is filled (on the last round) -> the game finishes by itself */
export function allRoundsFilled(g: GameRecord): boolean {
  if (g.currentRound !== g.config.rounds.length - 1) return false;
  return g.config.rounds.every((_, r) => roundFilled(g, r));
}

function settleSeries(g: GameRecord): GameRecord {
  if (!g.series) return g;
  const full = allRoundsFilled(g);
  if (full && g.status !== 'finished') return { ...g, status: 'finished', paused: false, finishedBy: 'quota' };
  if (!full && g.status === 'finished' && g.finishedBy === 'quota') return { ...g, status: 'playing', finishedBy: undefined };
  return g;
}

function addWinners(g: GameRecord, cardNos: number[], now: number): Winner[] {
  const existing = new Set(g.winners.filter((w) => w.round === g.currentRound).map((w) => w.cardNo));
  const add = cardNos
    .filter((no) => !existing.has(no))
    .map((cardNo) => ({ round: g.currentRound, cardNo, atDraw: g.draws.length, revealed: false, time: now }));
  return [...g.winners, ...add];
}

export function gameReducer(g: GameRecord, a: Timed<GameAction>): GameRecord {
  const now = a.now;
  const next = (patch: Partial<GameRecord>): GameRecord => ({ ...g, ...patch, updatedAt: now });
  switch (a.type) {
    case 'UPDATE_CONFIG':
      if (g.locked) return g;
      return next({ config: { ...g.config, ...a.patch } });
    case 'GENERATE':
      if (g.locked) return g;
      return next({
        seed: a.seed,
        attempts: a.attempts,
        config: a.config,
        frozen: a.frozen,
        locked: true,
        status: 'ready',
        log: log(g, now, 'generate', `สร้างใบ ${g.config.cardCount} ใบ`),
      });
    case 'FREEZE':
      if (!g.seed || g.frozen) return g; // never replace an existing snapshot's metadata
      return next({ config: a.config, frozen: a.frozen, log: log(g, now, 'freeze', a.note) });
    case 'RESTART_SAME_CARDS': {
      if (!g.seed || !g.frozen) return g;
      const extra: Partial<GameRecord> = {};
      let note = '';
      if (a.carryWinners) {
        const have = new Set((g.exclusions ?? []).map((e) => e.cardNo));
        const add: Exclusion[] = [];
        const games = [...(g.series?.games ?? []).map((x) => ({ no: x.no, winners: x.winners, rounds: x.rounds })), { no: gameNo(g), winners: g.winners, rounds: g.config.rounds }];
        for (const x of games)
          for (const w of x.winners)
            if (!have.has(w.cardNo)) {
              have.add(w.cardNo);
              add.push({ cardNo: w.cardNo, source: 'carryover', reason: `ได้รางวัลแล้ว: ${g.series ? `เกมที่ ${x.no} ` : ''}${x.rounds[w.round]?.name ?? ''}`.trim(), time: now });
            }
        extra.exclusions = [...(g.exclusions ?? []), ...add];
        note = ` · ตัดใบที่ได้รางวัลแล้วออก ${add.length} ใบ`;
      }
      if (g.drawBatches) extra.drawBatches = undefined;
      if (g.forfeits?.length) extra.forfeits = [];
      if (g.finishedBy) extra.finishedBy = undefined;
      if (g.series) extra.series = { ...g.series, index: 0, games: [] };
      return next({
        draws: [],
        winners: [],
        currentRound: 0,
        paused: false,
        status: 'ready',
        ...extra,
        log: log(g, now, 'restart', `เล่นใหม่ด้วยใบชุดเดิม (ชุดใบ ${g.frozen.setCode})` + note),
      });
    }
    case 'BACKUP_DONE':
      if (!g.frozen?.backupPending) return g;
      return next({ frozen: { ...g.frozen, backupPending: false } });
    case 'DRAW': {
      if (!canDraw(g).ok) return g;
      if (g.draws.includes(a.ball) || a.ball < g.config.poolMin || a.ball > g.config.poolMax) return g;
      const g2: GameRecord = { ...g, draws: [...g.draws, a.ball] };
      if (g.drawBatches) g2.drawBatches = [...batchIds(g), g.draws.length];
      return settleSeries({
        ...g2,
        status: 'playing',
        winners: addWinners(g2, a.winners, now),
        updatedAt: now,
        log: log(g, now, 'draw', `ลูกที่ ${g2.draws.length}: ${a.ball}` + (a.winners.length ? ` (ผู้ชนะ ${a.winners.join(', ')})` : '')),
      });
    }
    case 'DRAW_BATCH': {
      if (!canDraw(g).ok) return g;
      const balls = a.balls;
      if (balls.length < 1 || balls.length > MAX_BATCH || new Set(balls).size !== balls.length) return g;
      if (balls.some((b) => g.draws.includes(b) || !Number.isInteger(b) || b < g.config.poolMin || b > g.config.poolMax)) return g;
      const id = g.draws.length;
      const g2: GameRecord = { ...g, draws: [...g.draws, ...balls], drawBatches: [...batchIds(g), ...balls.map(() => id)] };
      const from = id + 1;
      const to = g2.draws.length;
      const what = balls.length === 1 ? `ลูกที่ ${to}: ${balls[0]}` : `ลูกที่ ${from}–${to} (สุ่มครั้งละ ${balls.length} ลูก): ${balls.join(', ')}`;
      return settleSeries({
        ...g2,
        status: 'playing',
        winners: addWinners(g2, a.winners, now),
        updatedAt: now,
        log: log(g, now, 'draw', what + (a.winners.length ? ` (ผู้ชนะ ${a.winners.join(', ')})` : '')),
      });
    }
    case 'UNDO': {
      if (g.draws.length === 0) return g;
      // a series game that ended by itself (quota filled) can still take back its last batch
      if (g.status === 'finished' && !(g.series && g.finishedBy === 'quota')) return g;
      const count = g.draws.length;
      const batch = lastBatch(g);
      const keep = count - batch.length;
      const last = g.draws[count - 1];
      const winners = g.winners.filter((w) => w.atDraw <= keep);
      const forfeits = (g.forfeits ?? []).filter((f) => f.atDraw <= keep);
      // move back to the earliest round that is no longer complete (if we advanced past it).
      // Forfeits that stay are counted as filled: only winners removed by this undo move the round back.
      let round = g.currentRound;
      for (let r = 0; r < g.currentRound; r++) {
        const want = g.config.rounds[r]?.winnersWanted ?? 1;
        if (winners.filter((w) => w.round === r).length + forfeits.filter((f) => f.round === r).length < want) {
          round = r;
          break;
        }
      }
      const extra: Partial<GameRecord> = {};
      if (g.drawBatches) extra.drawBatches = batchIds(g).slice(0, keep);
      if (g.forfeits && forfeits.length !== g.forfeits.length) extra.forfeits = forfeits;
      if (g.status === 'finished') {
        extra.status = 'playing';
        extra.finishedBy = undefined;
      }
      const what = batch.length === 1 ? `ยกเลิกลูกที่ ${count}: ${last}` : `ยกเลิกลูกที่ ${keep + 1}–${count} (${batch.length} ลูก): ${batch.join(', ')}`;
      return next({
        draws: g.draws.slice(0, keep),
        winners,
        currentRound: round,
        ...extra,
        log: log(g, now, 'undo', what),
      });
    }
    case 'NEXT_ROUND': {
      if (g.currentRound >= g.config.rounds.length - 1) return g;
      const g2 = { ...g, currentRound: g.currentRound + 1 };
      return settleSeries({
        ...g2,
        winners: addWinners(g2, a.winners, now),
        updatedAt: now,
        log: log(g, now, 'round', `เริ่ม ${g.config.rounds[g2.currentRound].name}`),
      });
    }
    case 'ADD_WINNERS':
      return settleSeries(next({ winners: addWinners(g, a.winners, now) }));
    case 'REVEAL': {
      const set = new Set(a.cardNos);
      return next({
        winners: g.winners.map((w) => (w.round === a.round && set.has(w.cardNo) ? { ...w, revealed: true } : w)),
        log: log(g, now, 'reveal', `เปิดผู้ชนะ ${g.config.rounds[a.round]?.name ?? ''}: ${a.cardNos.join(', ')}`),
      });
    }
    case 'SET_PAUSED':
      return next({ paused: a.paused, log: log(g, now, 'pause', a.paused ? 'พัก' : 'เล่นต่อ') });
    case 'SET_SETTINGS':
      return next({ settings: { ...g.settings, ...a.patch } });
    case 'END_GAME':
      if (g.series) {
        if (g.status === 'finished') return g;
        return next({ status: 'finished', paused: false, finishedBy: 'host', log: log(g, now, 'end', `จบเกมที่ ${gameNo(g)}`) });
      }
      return next({ status: 'finished', paused: false, log: log(g, now, 'end', 'จบเกม') });
    case 'FORFEIT': {
      const w = g.winners.find((x) => x.round === a.round && x.cardNo === a.cardNo);
      if (!w) return g;
      const g2: GameRecord = { ...g, winners: g.winners.filter((x) => x !== w) };
      const replacements = a.round === g.currentRound ? a.winners.filter((no) => no !== a.cardNo && !g.winners.some((x) => x.round === a.round && x.cardNo === no)) : [];
      const f: Forfeit = {
        round: w.round,
        cardNo: w.cardNo,
        atDraw: w.atDraw,
        time: w.time,
        wasRevealed: w.revealed,
        reason: a.reason.trim(),
        shownOnScreen: a.shownOnScreen,
        scope: g.series && a.scope === 'series' ? 'series' : 'game',
        forfeitedAt: now,
        atDrawCount: g.draws.length,
        replacements,
      };
      const g3: GameRecord = { ...g2, forfeits: [...(g.forfeits ?? []), f] };
      g3.winners = addWinners(g3, replacements, now);
      const detail =
        `ใบ ${a.cardNo} สละสิทธิ์ (${g.config.rounds[a.round]?.name ?? ''})` +
        (f.reason ? ` เหตุผล: ${f.reason}` : '') +
        (f.shownOnScreen ? ' · แสดงบนจอ' : ' · ไม่แสดงบนจอ') +
        (f.scope === 'series' ? ' · ตัดออกจากเกมถัดไปด้วย' : '') +
        (replacements.length ? ` · ผู้ชนะใหม่ ${replacements.join(', ')}` : '');
      return settleSeries({ ...g3, updatedAt: now, log: log(g, now, 'forfeit', detail) });
    }
    case 'UNDO_FORFEIT': {
      const f = (g.forfeits ?? []).find((x) => x.round === a.round && x.cardNo === a.cardNo);
      if (!f || !canUndoForfeit(g, f)) return g;
      const rep = new Set(f.replacements);
      const winners = g.winners.filter((w) => !(w.round === f.round && rep.has(w.cardNo)));
      winners.push({ round: f.round, cardNo: f.cardNo, atDraw: f.atDraw, revealed: false, time: f.time });
      return settleSeries({
        ...g,
        winners,
        forfeits: (g.forfeits ?? []).filter((x) => x !== f),
        updatedAt: now,
        log: log(g, now, 'forfeit-undo', `ยกเลิกการสละสิทธิ์ ใบ ${f.cardNo}` + (rep.size ? ` (ถอนผู้ชนะใหม่ ${f.replacements.join(', ')})` : '')),
      });
    }
    case 'SET_EXCLUSIONS': {
      if (!canEditExclusions(g)) return g;
      const lo = g.config.startNumber;
      const hi = lo + g.config.cardCount - 1;
      const rm = new Set(a.remove);
      const list = (g.exclusions ?? []).filter((e) => !rm.has(e.cardNo));
      const have = new Set(list.map((e) => e.cardNo));
      const added: number[] = [];
      for (const e of a.add) {
        if (!Number.isInteger(e.cardNo) || e.cardNo < lo || e.cardNo > hi || have.has(e.cardNo)) continue;
        have.add(e.cardNo);
        added.push(e.cardNo);
        list.push({ ...e, time: now });
      }
      const removed = (g.exclusions ?? []).filter((e) => rm.has(e.cardNo)).map((e) => e.cardNo);
      if (!added.length && !removed.length) return g;
      const parts = [];
      if (added.length) parts.push(`ตัดใบออก ${added.length} ใบ: ${compactRanges(added)}`);
      if (removed.length) parts.push(`คืนใบ ${removed.length} ใบ: ${compactRanges(removed)}`);
      return next({ exclusions: list, log: log(g, now, 'exclusion', parts.join(' · ') + (a.note ? ` (${a.note})` : '')) });
    }
    case 'SET_ROOM_MODE': {
      if (!canChangeRoomMode(g)) return g;
      if (a.mode === 'single') {
        if (!g.series) return g;
        return next({ series: null, log: log(g, now, 'room', 'รูปแบบห้อง: เกมเดียว') });
      }
      const planned = Math.min(MAX_SERIES_GAMES, Math.max(1, Math.floor(a.planned) || 3));
      if (g.series && g.series.planned === planned) return g;
      return next({
        series: { planned, index: 0, message: g.series?.message ?? DEFAULT_SERIES_MESSAGE, games: [] },
        log: log(g, now, 'room', `รูปแบบห้อง: หลายเกม (ซีรีส์) ${planned} เกม`),
      });
    }
    case 'SET_SERIES_MESSAGE':
      if (!g.series) return g;
      return next({ series: { ...g.series, message: a.message } });
    case 'SET_ROUNDS':
      if (!canEditSeriesRounds(g) || a.rounds.length === 0) return g;
      return next({ config: { ...g.config, rounds: a.rounds }, log: log(g, now, 'rounds', `ตั้งค่ารอบของเกมที่ ${gameNo(g)}: ${a.rounds.map((r) => `${r.name} (${r.winnersWanted})`).join(', ')}`) });
    case 'NEXT_GAME': {
      const s = g.series;
      if (!s || g.status !== 'finished') return g;
      const beyond = s.index + 1 >= s.planned;
      if (beyond && !a.extend) return g;
      const archived: ArchivedGame = {
        no: s.index + 1,
        rounds: g.config.rounds,
        draws: g.draws,
        drawBatches: g.drawBatches,
        winners: g.winners,
        forfeits: g.forfeits ?? [],
        currentRound: g.currentRound,
        finishedBy: g.finishedBy,
        endedAt: now,
        planned: s.planned,
      };
      return next({
        draws: [],
        drawBatches: undefined,
        winners: [],
        forfeits: [],
        currentRound: 0,
        paused: false,
        status: 'ready',
        finishedBy: undefined,
        series: { ...s, planned: beyond ? s.index + 2 : s.planned, index: s.index + 1, games: [...s.games, archived] },
        log: log(g, now, 'next-game', `${beyond ? 'เพิ่มเกม · ' : ''}เริ่มเกมที่ ${s.index + 2}`),
      });
    }
    case 'UNDO_NEXT_GAME': {
      const s = g.series;
      if (!s || !canUndoNextGame(g)) return g;
      const prev = s.games[s.games.length - 1];
      return next({
        config: { ...g.config, rounds: prev.rounds },
        draws: prev.draws,
        drawBatches: prev.drawBatches,
        winners: prev.winners,
        forfeits: prev.forfeits,
        currentRound: prev.currentRound,
        finishedBy: prev.finishedBy,
        status: 'finished',
        paused: false,
        series: { ...s, planned: prev.planned ?? s.planned, index: s.index - 1, games: s.games.slice(0, -1) },
        log: log(g, now, 'next-game-undo', `ยกเลิกการเริ่มเกมที่ ${s.index + 1} กลับไปเกมที่ ${prev.no}`),
      });
    }
    case 'LOG':
      return next({ log: log(g, now, a.logType, a.detail) });
  }
}

export function canUndoForfeit(g: GameRecord, f: Forfeit): boolean {
  if (g.draws.length > f.atDrawCount) return false; // a ball was drawn since
  const rep = new Set(f.replacements);
  // replacement winners that were already announced (or gave up too) cannot be taken back silently
  const reps = g.winners.filter((w) => w.round === f.round && rep.has(w.cardNo));
  if (reps.length !== rep.size || reps.some((w) => w.revealed)) return false;
  return !g.winners.some((w) => w.round === f.round && w.cardNo === f.cardNo);
}

/** Exclusions can change only before the first ball of the current game */
export const canEditExclusions = (g: GameRecord) => !!g.seed && g.draws.length === 0 && g.status !== 'finished';

export const canChangeRoomMode = (g: GameRecord) =>
  g.draws.length === 0 && g.winners.length === 0 && (g.series?.games.length ?? 0) === 0 && g.status !== 'finished';

/** Rounds of a later series game can be edited until its first ball */
export const canEditSeriesRounds = (g: GameRecord) => !!g.series && g.series.index > 0 && g.draws.length === 0 && g.status === 'ready';

export const canUndoNextGame = (g: GameRecord) =>
  !!g.series && g.series.games.length > 0 && g.draws.length === 0 && g.winners.length === 0 && g.status === 'ready';

/** "1-3, 7, 9-10" */
export function compactRanges(nos: number[]): string {
  const a = [...new Set(nos)].sort((x, y) => x - y);
  const out: string[] = [];
  for (let i = 0; i < a.length; ) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
    out.push(j > i ? `${a[i]}-${a[j]}` : String(a[i]));
    i = j + 1;
  }
  return out.join(', ');
}
