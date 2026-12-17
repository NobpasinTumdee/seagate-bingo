import { useState } from 'react';
import { t } from '../../i18n/th';
import { Modal } from '../ui';

/** "เล่นใหม่ด้วยใบชุดเดิม" confirmation with the carry-over checkbox (default on) */
export function RestartDialog({ name, code, series, onClose, onConfirm }: { name: string; code: string; series: boolean; onClose: () => void; onConfirm: (carryWinners: boolean) => void }) {
  const [carry, setCarry] = useState(true);
  return (
    <Modal open onClose={onClose} title={t.common.confirm}>
      <p className="confirm-msg">{t.cardSet.confirmRestart(name, code)}</p>
      {series && <div className="notice small">{t.cardSet.seriesNote}</div>}
      <label className="check">
        <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} />
        {t.cardSet.carryWinners}
      </label>
      <div className="dim small">{t.cardSet.carryWinnersHint}</div>
      <div className="row end gap">
        <button className="btn" onClick={onClose}>{t.common.cancel}</button>
        <button className="btn btn-primary" autoFocus onClick={() => onConfirm(carry)}>{t.common.confirm}</button>
      </div>
    </Modal>
  );
}
