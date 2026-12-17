import { useState } from 'react';
import { formatCardNo } from '../../core/cards';
import type { Winner } from '../../core/types';
import { t } from '../../i18n/th';
import { Modal } from '../ui';

export type ForfeitChoice = { reason: string; shownOnScreen: boolean; scope: 'game' | 'series' };

/** "สละสิทธิ์" dialog: reason, show on the TV (default = already revealed), series scope */
export function ForfeitDialog({ winner, roundName, series, onClose, onConfirm }: { winner: Winner; roundName: string; series: boolean; onClose: () => void; onConfirm: (c: ForfeitChoice) => void }) {
  const c = t.control;
  const [preset, setPreset] = useState(0);
  const [other, setOther] = useState('');
  const [shown, setShown] = useState(winner.revealed);
  const [scope, setScope] = useState(false);
  const isOther = preset === c.forfeitReasons.length - 1;
  const reason = preset < 0 ? '' : isOther ? other.trim() || c.forfeitReasons[preset] : c.forfeitReasons[preset];
  return (
    <Modal open onClose={onClose} title={c.forfeitTitle(formatCardNo(winner.cardNo))}>
      <div className="col gap-s">
        <div className="dim small">{roundName} · {t.common.draw} {winner.atDraw} · {winner.revealed ? c.revealed : c.notYet}</div>
        <div className="field">
          <span>{c.forfeitReason}</span>
          <div className="row gap-s wrap">
            <button type="button" className={`btn btn-s ${preset < 0 ? 'on' : ''}`} onClick={() => setPreset(-1)}>{t.common.none}</button>
            {c.forfeitReasons.map((r, i) => (
              <button type="button" key={r} className={`btn btn-s ${preset === i ? 'on' : ''}`} onClick={() => setPreset(i)}>{r}</button>
            ))}
          </div>
          {isOther && <input autoFocus placeholder={c.forfeitOther} value={other} onChange={(e) => setOther(e.target.value)} maxLength={120} />}
        </div>
        <label className="check">
          <input type="checkbox" checked={shown} onChange={(e) => setShown(e.target.checked)} />
          {c.forfeitShow}
        </label>
        <div className="dim small">{shown ? c.forfeitShowHint : c.forfeitHiddenHint}</div>
        {series && (
          <label className="check">
            <input type="checkbox" checked={scope} onChange={(e) => setScope(e.target.checked)} />
            {c.forfeitScope}
          </label>
        )}
        <div className="notice small">{c.forfeitQuota}</div>
        <div className="row end gap">
          <button className="btn" onClick={onClose}>{t.common.cancel}</button>
          <button className="btn btn-danger" onClick={() => onConfirm({ reason, shownOnScreen: shown, scope: series && scope ? 'series' : 'game' })}>{c.forfeitConfirm}</button>
        </div>
      </div>
    </Modal>
  );
}
