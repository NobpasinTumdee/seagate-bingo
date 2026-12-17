// Winning cards export (CSV for people, JSON for the app) and import as exclusions. Pure.
import { sha256, toHex, utf8 } from './bytes';
import { formatCardNo } from './cards';
import { canonical, cardCode } from './frozen';
import { gameNo, type GameRecord } from './game';
import type { Card, Exclusion, Forfeit, Round, Winner } from './types';

export const WINNERS_FORMAT = 'newyear-bingo-winners';
export const WINNERS_VERSION = 1;

export type WinnerEntry = {
  game: number;
  round: number;
  roundName: string;
  prize: string;
  cardNo: number;
  code: string;
  status: 'won' | 'forfeited';
  /** draw number when the card won */
  atDraw: number;
  time: number;
  reason?: string;
  /** forfeits only */
  scope?: 'game' | 'series';
  shownOnScreen?: boolean;
};

export type WinnersFile = {
  format: typeof WINNERS_FORMAT;
  version: number;
  setCode: string;
  gameId: string;
  eventName: string;
  /** game number of the room when exported (1 for single-game rooms) */
  game: number;
  series: boolean;
  exportedAt: number;
  entries: WinnerEntry[];
  /** sha256 of the canonical JSON of every other field */
  checksum: string;
};

/** Every winner and forfeit so far: earlier games of the series first, then the current game */
export function winnerEntries(g: GameRecord, byNo: Map<number, Card>): WinnerEntry[] {
  const code = (no: number) => {
    const c = byNo.get(no);
    return c ? cardCode(g, c) : '';
  };
  const out: WinnerEntry[] = [];
  const add = (game: number, rounds: Round[], winners: Winner[], forfeits: Forfeit[]) => {
    for (const w of winners)
      out.push({ game, round: w.round, roundName: rounds[w.round]?.name ?? '', prize: rounds[w.round]?.prize ?? '', cardNo: w.cardNo, code: code(w.cardNo), status: 'won', atDraw: w.atDraw, time: w.time });
    for (const f of forfeits)
      out.push({ game, round: f.round, roundName: rounds[f.round]?.name ?? '', prize: rounds[f.round]?.prize ?? '', cardNo: f.cardNo, code: code(f.cardNo), status: 'forfeited', atDraw: f.atDraw, time: f.time, reason: f.reason, scope: f.scope, shownOnScreen: f.shownOnScreen });
  };
  for (const a of g.series?.games ?? []) add(a.no, a.rounds, a.winners, a.forfeits);
  add(gameNo(g), g.config.rounds, g.winners, g.forfeits ?? []);
  return out.sort((a, b) => a.game - b.game || a.round - b.round || a.atDraw - b.atDraw || a.cardNo - b.cardNo);
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
/** Local time, independent of the browser's locale settings */
export function fmtTime(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const csvCell = (v: string | number) => {
  const s = String(v);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export const CSV_BOM = '﻿';

/** UTF-8 CSV with BOM (Excel shows Thai correctly) */
export function winnersCsv(g: GameRecord, entries: WinnerEntry[]): string {
  const head = ['ชุดใบ', 'เกมที่', 'รอบ', 'รางวัล', 'เลขใบ', 'รหัสตรวจ', 'สถานะ', 'ลูกที่ (ตอนได้รางวัล)', 'เวลา', 'หมายเหตุ'];
  const rows = entries.map((e) => [
    g.frozen?.setCode ?? '',
    e.game,
    e.roundName,
    e.prize,
    formatCardNo(e.cardNo),
    e.code,
    e.status === 'won' ? 'ได้รางวัล' : 'สละสิทธิ์',
    e.atDraw,
    fmtTime(e.time),
    e.status === 'forfeited' ? [e.reason, e.scope === 'series' ? 'ตัดออกจากเกมถัดไปด้วย' : ''].filter(Boolean).join(' · ') : '',
  ]);
  return CSV_BOM + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

async function checksumOf(body: Omit<WinnersFile, 'checksum'>): Promise<string> {
  return 'sha256:' + toHex(await sha256(utf8(canonical(body))));
}

export async function winnersJson(g: GameRecord, entries: WinnerEntry[], now: number): Promise<string> {
  if (!g.frozen) throw new Error('game is not frozen');
  const body: Omit<WinnersFile, 'checksum'> = {
    format: WINNERS_FORMAT,
    version: WINNERS_VERSION,
    setCode: g.frozen.setCode,
    gameId: g.id,
    eventName: g.config.eventName,
    game: gameNo(g),
    series: !!g.series,
    exportedAt: now,
    entries,
  };
  return JSON.stringify({ ...body, checksum: await checksumOf(body) }, null, 1);
}

export function winnersFileName(g: GameRecord, ext: 'csv' | 'json'): string {
  const name = g.config.eventName.replace(/[^\p{L}\p{M}\p{N}]+/gu, '') || 'Bingo';
  const code = g.frozen ? '_' + g.frozen.setCode : '';
  return `${name}${code}_เกม${gameNo(g)}_ผู้ชนะ.${ext}`;
}

export const T_NOT_WINNERS = 'ไฟล์นี้ไม่ใช่ไฟล์รายชื่อผู้ชนะของเกมบิงโก (ใช้ไฟล์ .json ที่ส่งออกจาก “ส่งออกผู้ชนะ”)';
export const T_WINNERS_TAMPERED = 'ไฟล์รายชื่อผู้ชนะเสียหายหรือถูกแก้ไข (checksum ไม่ตรง) จึงไม่นำเข้า';
export const T_OTHER_SET = (file: string, mine: string) => `ไฟล์นี้เป็นของใบชุด ${file} แต่เกมนี้ใช้ใบชุด ${mine} — เป็นใบคนละชุด จึงนำเข้าไม่ได้`;

export type ExclusionPreview = {
  setCode: string;
  /** one per card (duplicates merged), sorted by card number */
  add: Exclusion[];
  /** already excluded on this machine */
  already: number[];
  /** forfeits limited to their own game: eligible again, not excluded */
  skipped: number[];
};

/** Validate a winners JSON file against this game's card set and turn it into exclusions */
export async function prepareExclusionImport(text: string, g: GameRecord): Promise<ExclusionPreview> {
  let raw: Partial<WinnersFile>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(T_NOT_WINNERS);
  }
  if (!raw || raw.format !== WINNERS_FORMAT || !Array.isArray(raw.entries) || typeof raw.checksum !== 'string') throw new Error(T_NOT_WINNERS);
  if ((raw.version ?? 0) > WINNERS_VERSION) throw new Error('ไฟล์นี้มาจากแอปรุ่นใหม่กว่า กรุณาอัปเดตแอปก่อน');
  const { checksum, ...body } = raw as WinnersFile;
  if ((await checksumOf(body)) !== checksum) throw new Error(T_WINNERS_TAMPERED);
  const mine = g.frozen?.setCode ?? '';
  if (body.setCode !== mine) throw new Error(T_OTHER_SET(String(body.setCode), mine));
  const lo = g.config.startNumber;
  const hi = lo + g.config.cardCount - 1;
  const have = new Set((g.exclusions ?? []).map((e) => e.cardNo));
  const map = new Map<number, Exclusion>();
  const already = new Set<number>();
  const skipped = new Set<number>();
  for (const e of body.entries) {
    if (!Number.isInteger(e.cardNo) || e.cardNo < lo || e.cardNo > hi) throw new Error(T_WINNERS_TAMPERED);
    const where = `${body.series ? `เกมที่ ${e.game} ` : ''}${e.roundName}${e.prize ? ` (${e.prize})` : ''}`;
    let reason: string | null = null;
    if (e.status === 'won') reason = `ได้รางวัลแล้ว: ${where}`;
    else if (e.scope === 'series') reason = `สละสิทธิ์และตัดออก: ${where}`;
    if (!reason) {
      skipped.add(e.cardNo);
      continue;
    }
    if (have.has(e.cardNo)) {
      already.add(e.cardNo);
      continue;
    }
    if (!map.has(e.cardNo)) map.set(e.cardNo, { cardNo: e.cardNo, source: 'import', reason, time: 0 });
  }
  for (const no of map.keys()) skipped.delete(no);
  for (const no of already) skipped.delete(no);
  return { setCode: body.setCode, add: [...map.values()].sort((a, b) => a.cardNo - b.cardNo), already: [...already].sort((a, b) => a - b), skipped: [...skipped].sort((a, b) => a - b) };
}
