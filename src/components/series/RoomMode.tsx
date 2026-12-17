import { canChangeRoomMode, MAX_SERIES_GAMES, type GameRecord } from '../../core/game';
import { t } from '../../i18n/th';
import { dispatch } from '../../state/gameStore';

/** "รูปแบบห้อง": single game (as before) or a series of games with one frozen card set */
export function RoomMode({ game }: { game: GameRecord }) {
  const s = t.setup;
  const can = canChangeRoomMode(game);
  const series = game.series ?? null;
  const planned = series?.planned ?? 3;
  const set = (mode: 'single' | 'series', n = planned) => dispatch({ type: 'SET_ROOM_MODE', mode, planned: n });
  return (
    <section className="panel room-mode">
      <div className="row gap wrap">
        <h3>{s.roomMode}</h3>
        <div className="seg">
          <button type="button" className={!series ? 'active' : ''} disabled={!can} onClick={() => set('single')}>{s.roomSingle}</button>
          <button type="button" className={series ? 'active' : ''} disabled={!can} onClick={() => set('series')}>{s.roomSeries}</button>
        </div>
        {series && (
          <label className="field narrow">
            <span>{s.plannedGames}</span>
            <input type="number" min={1} max={MAX_SERIES_GAMES} value={planned} disabled={!can} onChange={(e) => set('series', Math.min(MAX_SERIES_GAMES, Math.max(1, parseInt(e.target.value || '1', 10))))} />
          </label>
        )}
      </div>
      <div className="dim small">{series ? s.roomHintSeries : s.roomHintSingle}</div>
      {game.locked && <div className="dim small">{can ? s.roomLockedNote : s.roomLocked}</div>}
    </section>
  );
}
