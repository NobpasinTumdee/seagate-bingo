// Download the winners list (CSV for people, JSON for the app)
import type { GameRecord } from '../core/game';
import { winnerEntries, winnersCsv, winnersFileName, winnersJson } from '../core/winnersExport';
import { downloadText } from '../components/ui';
import { ensureCardSet } from './cardSet';

export async function exportWinners(g: GameRecord, fmt: 'csv' | 'json'): Promise<void> {
  const set = await ensureCardSet(g);
  if (!set || !g.frozen) throw new Error('โหลดข้อมูลใบไม่สำเร็จ จึงส่งออกรายชื่อผู้ชนะไม่ได้');
  const entries = winnerEntries(g, set.byNo);
  if (fmt === 'csv') downloadText(winnersFileName(g, 'csv'), winnersCsv(g, entries), 'text/csv;charset=utf-8');
  else downloadText(winnersFileName(g, 'json'), await winnersJson(g, entries, Date.now()));
}
