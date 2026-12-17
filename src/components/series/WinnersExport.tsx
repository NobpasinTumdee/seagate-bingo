import { useState } from 'react';
import type { GameRecord } from '../../core/game';
import { t } from '../../i18n/th';
import { exportWinners } from '../../state/winnersIO';
import { Modal } from '../ui';

/** Button + small dialog: winners as CSV (Excel) or JSON (for "import exclusions") */
export function WinnersExportButton({ game, className = 'btn btn-s', label = t.control.exportWinners }: { game: GameRecord; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fmt: 'csv' | 'json') => {
    try {
      await exportWinners(game, fmt);
      setOpen(false);
    } catch (e) {
      setMsg(String((e as Error).message));
    }
  };
  if (!game.frozen) return null;
  return (
    <>
      <button className={className} onClick={() => { setMsg(null); setOpen(true); }}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={label}>
        <div className="col gap-s">
          <button className="btn btn-primary" onClick={() => run('csv')}>{t.control.exportCsv}</button>
          <button className="btn" onClick={() => run('json')}>{t.control.exportJson}</button>
          <div className="dim small">{t.control.exportWinnersHint}</div>
          {msg && <div className="notice bad">{msg}</div>}
        </div>
      </Modal>
    </>
  );
}
