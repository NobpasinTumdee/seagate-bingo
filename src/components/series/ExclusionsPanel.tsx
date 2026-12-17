import { useRef, useState } from 'react';
import { eligibleCount, parseCardList } from '../../core/eligibility';
import { formatCardNo } from '../../core/cards';
import { canEditExclusions, compactRanges, type GameRecord } from '../../core/game';
import { prepareExclusionImport, type ExclusionPreview } from '../../core/winnersExport';
import { t } from '../../i18n/th';
import { dispatch } from '../../state/gameStore';
import { Modal } from '../ui';

/** Excluded cards of the card set: import a winners JSON, add / remove by hand (before the first ball) */
export function ExclusionsPanel({ game }: { game: GameRecord }) {
  const c = t.control;
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ExclusionPreview | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [reason, setReason] = useState('');
  const editable = canEditExclusions(game);
  const list = game.exclusions ?? [];
  const lo = game.config.startNumber;
  const hi = lo + game.config.cardCount - 1;
  const { eligible, total } = eligibleCount(game);

  const onFile = async (f?: File) => {
    if (fileRef.current) fileRef.current.value = '';
    if (!f) return;
    try {
      setPreview(await prepareExclusionImport(await f.text(), game));
      setMsg(null);
    } catch (e) {
      setMsg(String((e as Error).message));
    }
  };

  const addManual = () => {
    try {
      const nos = parseCardList(input, lo, hi);
      if (!nos.length) return;
      const r = reason.trim() || c.manualReasonDefault;
      dispatch({ type: 'SET_EXCLUSIONS', add: nos.map((cardNo) => ({ cardNo, source: 'manual', reason: r, time: 0 })), remove: [], note: r });
      setInput('');
      setMsg(null);
    } catch (e) {
      setMsg(String((e as Error).message));
    }
  };

  // eligible count after applying an import preview
  const after = preview ? eligible - preview.add.filter((e) => e.cardNo >= lo && e.cardNo <= hi).length : 0;

  return (
    <div className="panel ctl-excl">
      <div className="row between">
        <h3>{c.exclusions} ({list.length})</h3>
        <span className="dim small">{c.eligible(eligible, total)}</span>
      </div>
      {editable ? (
        <>
          <div className="dim small">{c.exclusionsHint}</div>
          <button className="btn btn-s" onClick={() => fileRef.current?.click()}>{c.importExclusions}</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          <form className="col gap-s" onSubmit={(e) => { e.preventDefault(); addManual(); }}>
            <div className="dim small">{c.manualExclude}</div>
            <div className="row gap-s">
              <input className="grow" placeholder={c.manualPlaceholder} value={input} onChange={(e) => setInput(e.target.value)} />
            </div>
            <div className="row gap-s">
              <input className="grow" placeholder={`${c.manualReason}: ${c.manualReasonDefault}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} />
              <button className="btn btn-s" type="submit" disabled={!input.trim()}>{c.exclude}</button>
            </div>
          </form>
        </>
      ) : null}
      {msg && <div className="notice bad small">{msg}</div>}
      {list.length > 0 && (
        <div className="excl-list">
          {list.slice().sort((a, b) => a.cardNo - b.cardNo).map((e) => (
            <div key={e.cardNo} className="excl-row">
              <b>{formatCardNo(e.cardNo)}</b>
              <span className="dim small grow" title={e.reason}>{c.exclSources[e.source]} · {e.reason}</span>
              {editable && (
                <button className="btn btn-s" onClick={() => dispatch({ type: 'SET_EXCLUSIONS', add: [], remove: [e.cardNo] })}>{c.restoreCard}</button>
              )}
            </div>
          ))}
        </div>
      )}
      {preview && (
        <Modal open onClose={() => setPreview(null)} title={c.exclPreviewTitle} wide>
          <div className="col gap-s">
            <div className="notice">{preview.add.length ? c.exclPreview(preview.add.length, after, total) : c.exclNone}</div>
            {preview.already.length > 0 && <div className="dim small">{c.exclAlready(preview.already.length)}: {compactRanges(preview.already)}</div>}
            {preview.skipped.length > 0 && <div className="dim small">{c.exclSkipped(preview.skipped.length)}: {compactRanges(preview.skipped)}</div>}
            {preview.add.length > 0 && (
              <div className="excl-list tall">
                {preview.add.map((e) => (
                  <div key={e.cardNo} className="excl-row"><b>{formatCardNo(e.cardNo)}</b><span className="dim small">{e.reason}</span></div>
                ))}
              </div>
            )}
            <div className="row end gap">
              <button className="btn" onClick={() => setPreview(null)}>{t.common.cancel}</button>
              <button
                className="btn btn-primary"
                disabled={!preview.add.length}
                onClick={() => {
                  dispatch({ type: 'SET_EXCLUSIONS', add: preview.add, remove: [], note: `นำเข้าจากไฟล์ผู้ชนะ ชุดใบ ${preview.setCode}` });
                  setPreview(null);
                }}
              >
                {c.exclApply} ({preview.add.length})
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
