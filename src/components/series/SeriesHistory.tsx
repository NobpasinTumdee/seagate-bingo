import { formatCardNo } from '../../core/cards';
import { gameNo, type GameRecord } from '../../core/game';
import { ballLabel } from '../../core/symbols';
import type { Forfeit, Round, Winner } from '../../core/types';
import { t } from '../../i18n/th';

type GameView = { no: number; rounds: Round[]; draws: number[]; winners: Winner[]; forfeits: Forfeit[]; current: boolean; finished: boolean };

function views(g: GameRecord): GameView[] {
  const out: GameView[] = (g.series?.games ?? []).map((a) => ({ no: a.no, rounds: a.rounds, draws: a.draws, winners: a.winners, forfeits: a.forfeits, current: false, finished: true }));
  out.push({ no: gameNo(g), rounds: g.config.rounds, draws: g.draws, winners: g.winners, forfeits: g.forfeits ?? [], current: true, finished: g.status === 'finished' });
  return out;
}

/** Read-only winners / forfeits of every game of the room (current game last) */
export function SeriesHistory({ game, only }: { game: GameRecord; only?: 'finished' }) {
  const c = t.control;
  const list = views(game).filter((v) => only !== 'finished' || !v.current || v.finished);
  return (
    <div className="series-history">
      {list.map((v) => (
        <section key={v.no} className={`sh-game ${v.current ? 'cur' : ''}`}>
          <h4>
            {game.series ? c.gameN(v.no) : game.config.eventName} · {t.control.drawnCount(v.draws.length, game.config.poolMax - game.config.poolMin + 1)}
            {v.finished && <span className="status-pill st-finished">{t.library.statuses.finished}</span>}
            {!v.finished && <span className="status-pill st-playing">{c.readOnly}</span>}
          </h4>
          {v.rounds.map((r, i) => {
            const ws = v.winners.filter((w) => w.round === i);
            const ff = v.forfeits.filter((f) => f.round === i);
            return (
              <div key={r.id + i} className="sh-round">
                <span className="sh-round-name">{r.name}</span>
                <span className="dim small">{r.prize}</span>
                <span className="sh-cards">
                  {ws.length === 0 && ff.length === 0 && <span className="dim">—</span>}
                  {ws.map((w) => <span key={'w' + w.cardNo} className={`wchip ${w.revealed ? 'revealed' : ''}`}>{formatCardNo(w.cardNo)} <small>{t.common.draw} {w.atDraw}</small></span>)}
                  {ff.map((f) => (
                    <span key={'f' + f.cardNo} className="wchip forfeited" title={f.reason}>
                      {formatCardNo(f.cardNo)} <small>{c.forfeited}{f.reason ? ` · ${f.reason}` : ''}{f.scope === 'series' ? ' · ⛔' : ''}</small>
                    </span>
                  ))}
                </span>
              </div>
            );
          })}
          {v.draws.length > 0 && <div className="sh-draws dim small">{v.draws.map((d) => ballLabel(game.config, d)).join(' · ')}</div>}
        </section>
      ))}
    </div>
  );
}
