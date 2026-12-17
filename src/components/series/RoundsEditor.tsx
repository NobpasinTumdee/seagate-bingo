import { useState } from 'react';
import { eligibleCount } from '../../core/eligibility';
import { gameNo, type GameRecord } from '../../core/game';
import { BUILTIN_PATTERNS, compilePattern, previewGrid } from '../../core/patterns';
import { newId } from '../../core/rng';
import type { Round } from '../../core/types';
import { t } from '../../i18n/th';
import { dispatch } from '../../state/gameStore';
import { Estimator } from '../Estimator';
import { Modal, PatternGrid } from '../ui';

/** Rounds of a later series game (copied from the previous game, editable until its first ball) */
export function RoundsEditor({ game, onClose }: { game: GameRecord; onClose: () => void }) {
  const cfg = game.config;
  const [rounds, setRounds] = useState<Round[]>(() => structuredClone(cfg.rounds));
  const [errors, setErrors] = useState<string[]>([]);
  const update = (id: string, p: Partial<Round>) => setRounds((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const patterns = [...BUILTIN_PATTERNS, ...cfg.customPatterns.filter((p) => !p.size || p.size === cfg.size)];
  const { eligible } = eligibleCount(game);

  const save = () => {
    const errs: string[] = [];
    if (rounds.length === 0) errs.push('ต้องมีอย่างน้อย 1 รอบ');
    const clean = rounds.map((r) => ({ ...r, patternIds: r.patternIds.filter((id) => compilePattern(id, cfg.size, cfg.customPatterns).masks.length > 0) }));
    clean.forEach((r) => {
      if (r.patternIds.length === 0) errs.push(`${r.name}: ยังไม่ได้เลือกลายที่ชนะ`);
      if (!(r.winnersWanted >= 1)) errs.push(`${r.name}: จำนวนผู้ชนะต้องอย่างน้อย 1`);
    });
    setErrors(errs);
    if (errs.length) return;
    dispatch({ type: 'SET_ROUNDS', rounds: clean });
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={t.control.roundsForGame(gameNo(game))} wide>
      <div className="col gap-s">
        <div className="dim small">{t.control.roundsHint}</div>
        {rounds.map((r, idx) => (
          <div key={r.id} className="round-edit">
            <div className="row gap wrap">
              <span className="round-no">{idx + 1}</span>
              <label className="field grow">
                <span>{t.setup.roundName}</span>
                <input value={r.name} onChange={(e) => update(r.id, { name: e.target.value })} />
              </label>
              <label className="field grow">
                <span>{t.setup.prize}</span>
                <input value={r.prize} onChange={(e) => update(r.id, { prize: e.target.value })} />
              </label>
              <label className="field narrow">
                <span>{t.setup.winnersWanted}</span>
                <input type="number" min={1} max={50} value={r.winnersWanted} onChange={(e) => update(r.id, { winnersWanted: Math.max(1, parseInt(e.target.value || '1', 10)) })} />
              </label>
              <div className="round-tools">
                <button type="button" className="btn-icon" disabled={idx === 0} onClick={() => setRounds((a0) => { const a = a0.slice(); [a[idx - 1], a[idx]] = [a[idx], a[idx - 1]]; return a; })} aria-label="up">▲</button>
                <button type="button" className="btn-icon" disabled={idx === rounds.length - 1} onClick={() => setRounds((a0) => { const a = a0.slice(); [a[idx + 1], a[idx]] = [a[idx], a[idx + 1]]; return a; })} aria-label="down">▼</button>
                <button type="button" className="btn-icon danger" disabled={rounds.length <= 1} onClick={() => setRounds((a) => a.filter((x) => x.id !== r.id))} aria-label={t.common.delete}>✕</button>
              </div>
            </div>
            <div className="dim small">{t.setup.patterns}</div>
            <div className="pattern-picks">
              {patterns.map((p) => {
                const on = r.patternIds.includes(p.id);
                const comp = compilePattern(p.id, cfg.size, cfg.customPatterns);
                return (
                  <button type="button" key={p.id} className={`pattern-pick ${on ? 'on' : ''}`} onClick={() => update(r.id, { patternIds: on ? r.patternIds.filter((x) => x !== p.id) : [...r.patternIds, p.id] })}>
                    <PatternGrid size={cfg.size} cells={previewGrid(comp, cfg.size)} />
                    <span>{p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => setRounds((a) => [...a, { id: newId('r'), name: `รอบที่ ${a.length + 1}`, prize: '', winnersWanted: 1, patternIds: ['anyLine'] }])}>{t.setup.addRound}</button>
        {/* suspense estimate with only the cards that can still win */}
        <Estimator cfg={{ ...cfg, rounds, cardCount: Math.max(1, eligible) }} />
        {errors.length > 0 && (
          <div className="notice bad"><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></div>
        )}
        <div className="row end gap">
          <button className="btn" onClick={onClose}>{t.common.cancel}</button>
          <button className="btn btn-primary" onClick={save}>{t.common.save}</button>
        </div>
      </div>
    </Modal>
  );
}
