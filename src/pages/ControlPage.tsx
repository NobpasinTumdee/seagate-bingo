import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatCardNo } from '../core/cards';
import { cardCode } from '../core/frozen';
import { blockedSet, eligibleCount, eligibleNextGame, type BlockedState } from '../core/eligibility';
import { canDraw, canEditSeriesRounds, canUndoForfeit, canUndoNextGame, clampBatch, gameNo, lastBatch, MAX_BATCH, type GameRecord } from '../core/game';
import type { Winner } from '../core/types';
import { maskCells } from '../core/patterns';
import { drawAction, forfeitAction, pickBalls } from '../core/host';
import { ballLabel } from '../core/symbols';
import { checkCard, parseCardInput, type CheckResult } from '../core/verify';
import { Ball } from '../components/Ball';
import { CardView } from '../components/CardView';
import { Stage } from '../components/stage/Stage';
import { hasThaiVoice, unlockAudio } from '../components/stage/audio';
import { Modal, NoGame, PatternGrid, useConfirm } from '../components/ui';
import { t } from '../i18n/th';
import { exportBackup } from '../state/backupIO';
import { useCardSet } from '../state/cardSet';
import { getEngine } from '../state/engine';
import { SetCodeBadge } from '../components/SetCode';
import { dispatch, useGame } from '../state/gameStore';
import { buildPublicState, drawTiming, prefersReducedMotion, type LiveState, type PublicCard } from '../state/publicState';
import { ExclusionsPanel } from '../components/series/ExclusionsPanel';
import { ForfeitDialog, type ForfeitChoice } from '../components/series/ForfeitDialog';
import { RestartDialog } from '../components/series/RestartDialog';
import { RoundsEditor } from '../components/series/RoundsEditor';
import { SeriesHistory } from '../components/series/SeriesHistory';
import { WinnersExportButton } from '../components/series/WinnersExport';
import { createHost } from '../state/sync';
import { THEMES } from '../themes';

const isTyping = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

export default function ControlPage() {
  const game = useGame();
  const cardSet = useCardSet(game);
  const engine = useMemo(() => getEngine(game, cardSet.set), [game, cardSet.set]);
  const [live, setLive] = useState<LiveState>({ reveal: null, showCard: null, rulesOpen: false });
  const [animating, setAnimating] = useState(false);
  const [presenter, setPresenter] = useState(false);
  const [barOpen, setBarOpen] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [checkInput, setCheckInput] = useState('');
  const [checked, setChecked] = useState<{ no: number; code: string } | null>(null);
  const checkRef = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const animTimer = useRef<number>(0);
  const [thaiVoice, setThaiVoice] = useState(true);
  const [forfeiting, setForfeiting] = useState<Winner | null>(null);
  const [restartOpen, setRestartOpen] = useState(false);
  const [roundsOpen, setRoundsOpen] = useState(false);
  const [allGamesOpen, setAllGamesOpen] = useState(false);
  const transitionTimer = useRef<number>(0);
  useEffect(() => () => clearTimeout(transitionTimer.current), []);

  const ps = useMemo(() => (game ? buildPublicState(game, engine, live) : null), [game, engine, live]);
  const psRef = useRef(ps);
  psRef.current = ps;
  const hostRef = useRef<ReturnType<typeof createHost> | null>(null);

  useEffect(() => {
    hostRef.current = createHost(() => psRef.current);
    return () => hostRef.current?.close();
  }, []);
  useEffect(() => {
    if (ps) hostRef.current?.publish(ps);
  }, [ps]);

  useEffect(() => {
    const check = () => setThaiVoice(hasThaiVoice());
    check();
    const tm = setTimeout(check, 1500);
    return () => clearTimeout(tm);
  }, []);

  // warn before closing the tab mid-game
  useEffect(() => {
    if (game?.status !== 'playing') return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [game?.status]);

  const g = game;
  const cfg = g?.config;
  const drawState = g ? canDraw(g) : { ok: false };
  const total = cfg ? cfg.poolMax - cfg.poolMin + 1 : 0;
  const round = cfg?.rounds[g!.currentRound];
  const nextRound = cfg?.rounds[g!.currentRound + 1];
  const roundWinners = g ? g.winners.filter((w) => w.round === g.currentRound) : [];
  const roundComplete = !!round && roundWinners.length >= round.winnersWanted;
  const pending = roundWinners.filter((w) => !w.revealed);
  const alertList = animating ? [] : pending.filter((w) => !dismissed.has(`${w.round}:${w.cardNo}`));
  // cards that cannot win in this game (excluded / won or forfeited earlier / forfeited now)
  const blocked = useMemo(() => (g ? blockedSet(g) : new Set<number>()), [g]);
  const away = useMemo(() => (g && engine ? engine.evaluate(g.draws, g.currentRound, g.winners, blocked) : null), [g, engine, blocked]);

  const draw = useCallback(() => {
    const cur = game;
    if (!cur || !engine || animating) return;
    if (!canDraw(cur).ok) return;
    unlockAudio();
    // k distinct balls chosen with crypto at the moment of pressing (no pre-generated order);
    // winners are evaluated after the whole batch
    const balls = pickBalls(cur, cur.settings.batchSize);
    const k = balls.length;
    setLive((l) => ({ ...l, showCard: null, reveal: null, forfeit: null, transition: null }));
    // committed (and persisted) before the animation starts
    dispatch(drawAction(cur, engine, balls));
    setAnimating(true);
    clearTimeout(animTimer.current);
    animTimer.current = window.setTimeout(() => setAnimating(false), drawTiming(cur.settings.speed, prefersReducedMotion(), k, cur.settings.drawAnim).total);
  }, [game, engine, animating]);
  useEffect(() => () => clearTimeout(animTimer.current), []);

  const canUndoDraw = !!game && game.draws.length > 0 && (game.status !== 'finished' || (!!game.series && game.finishedBy === 'quota'));

  const undo = useCallback(() => {
    if (!game || !canUndoDraw || animating) return;
    const batch = lastBatch(game);
    const msg = batch.length > 1 ? t.control.confirmUndoBatch(batch.map((v) => ballLabel(game.config, v))) : t.control.confirmUndo(ballLabel(game.config, batch[0]));
    confirm.ask(msg, () => {
      dispatch({ type: 'UNDO' });
      setLive((l) => ({ ...l, reveal: null, showCard: null, forfeit: null }));
    });
  }, [game, animating, confirm, canUndoDraw]);

  const goNextRound = useCallback(() => {
    if (!game || !engine || !nextRound) return;
    const run = () => {
      const res = engine.evaluate(game.draws, game.currentRound + 1, game.winners, blocked);
      dispatch({ type: 'NEXT_ROUND', winners: res.newWinners });
      setLive((l) => ({ ...l, reveal: null, showCard: null }));
    };
    if (!roundComplete) confirm.ask(t.control.confirmNextRound, run);
    else run();
  }, [game, engine, nextRound, roundComplete, confirm, blocked]);

  const publicCard = (no: number, r: number): PublicCard | null => {
    if (!engine || !game) return null;
    const st = engine.cardStatus(no, game.draws, r);
    if (!st.card) return null;
    return { no, cells: st.card.cells, win: st.mask ? maskCells(st.mask) : [] };
  };

  const reveal = useCallback(
    (cardNos: number[], round?: number) => {
      if (!game || cardNos.length === 0) return;
      const r = round ?? game.currentRound;
      const cards = cardNos.map((no) => publicCard(no, r)).filter((c): c is PublicCard => !!c);
      setLive((l) => ({ ...l, showCard: null, reveal: { seq: Date.now(), round: r, roundName: game.config.rounds[r].name, prize: game.config.rounds[r].prize, cards } }));
      dispatch({ type: 'REVEAL', round: r, cardNos });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game, engine],
  );

  const doForfeit = (w: Winner, c: ForfeitChoice) => {
    if (!game || !engine) return;
    // a slot is freed: cards that already complete the round become winners now (not on the next ball)
    dispatch(forfeitAction(game, engine, w, c));
    setLive((l) => ({
      ...l,
      reveal: l.reveal && l.reveal.cards.some((x) => x.no === w.cardNo) ? null : l.reveal,
      showCard: l.showCard?.card.no === w.cardNo ? null : l.showCard,
      forfeit: c.shownOnScreen ? { seq: Date.now(), cardNo: w.cardNo, roundName: game.config.rounds[w.round]?.name ?? '' } : null,
    }));
    setForfeiting(null);
  };

  const showTransition = (g2: GameRecord) => {
    if (!g2.series) return;
    clearTimeout(transitionTimer.current);
    setLive((l) => ({ ...l, reveal: null, showCard: null, forfeit: null, transition: { seq: Date.now(), game: gameNo(g2), planned: g2.series!.planned, message: g2.series!.message } }));
    transitionTimer.current = window.setTimeout(() => setLive((l) => ({ ...l, transition: null })), 15000);
  };

  const nextGame = () => {
    if (!game?.series) return;
    const s = game.series;
    const n = s.index + 2;
    const beyond = s.index + 1 >= s.planned;
    const after = eligibleNextGame(game);
    const go = () => {
      const g2 = dispatch({ type: 'NEXT_GAME', extend: beyond });
      if (g2 && g2 !== game) showTransition(g2);
    };
    const ask = () => confirm.ask(t.control.confirmNextGame(n, after.eligible, after.total), go);
    if (beyond) confirm.ask(t.control.confirmAddGame(s.planned, n), () => setTimeout(ask, 0));
    else ask();
  };

  const togglePause = useCallback(() => game && dispatch({ type: 'SET_PAUSED', paused: !game.paused }), [game]);

  // keyboard shortcuts
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (confirm.open) return;
      if (isTyping(e)) return;
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        draw();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        // never crosses a game boundary: only the current game's last batch
        e.preventDefault();
        undo();
      } else if (e.ctrlKey || e.metaKey || e.altKey) return;
      else if (e.key === 'p' || e.key === 'P') togglePause();
      else if (e.key === 'n' || e.key === 'N') goNextRound();
      else if (e.key === 'r' || e.key === 'R') reveal(pending.map((w) => w.cardNo));
      else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        if (presenter) setBarOpen(true);
        setTimeout(() => checkRef.current?.focus(), 50);
      } else if (e.key === 'h' || e.key === 'H') setBarOpen((b) => !b);
      else if (e.key === 'm' || e.key === 'M') game && dispatch({ type: 'SET_SETTINGS', patch: { sound: !game.settings.sound } });
      else if (e.key === '?') setHelpOpen(true);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [draw, undo, togglePause, goNextRound, reveal, pending, presenter, game, confirm.open]);

  const checkResult: CheckResult | null = useMemo(() => {
    if (!checked || !game || !engine) return null;
    return checkCard(game, engine, checked.no, checked.code);
  }, [checked, game, engine]);

  if (!game || !cfg) return <NoGame />;
  if (game.seed && !engine) {
    return (
      <div className="page center-page">
        {cardSet.error ? <div className="notice bad">{cardSet.error}</div> : <div className="dim">{t.cardSet.loading}</div>}
      </div>
    );
  }
  if (!game.seed || !engine) {
    return (
      <div className="page center-page">
        <div className="notice warn">{t.print.notGenerated}</div>
        <Link className="btn btn-primary" to="/setup">{t.nav.setup}</Link>
      </div>
    );
  }

  const latest = game.draws[game.draws.length - 1];
  const drawnSet = new Set(game.draws);
  const settings = game.settings;
  const setS = (patch: Partial<typeof settings>) => dispatch({ type: 'SET_SETTINGS', patch });
  const drawDisabled = !drawState.ok || animating;
  const batchSize = clampBatch(settings.batchSize);
  const ballsLeft = total - game.draws.length;
  const series = game.series ?? null;
  const elig = eligibleCount(game);
  const latestBatch = lastBatch(game);
  const pendingAll = game.winners.filter((w) => !w.revealed);
  const nextElig = eligibleNextGame(game);
  const drawLabel = animating ? t.control.drawing : game.status === 'finished' ? t.control.finished : game.paused ? t.control.paused : game.draws.length >= total ? t.control.noBalls : t.control.draw;

  const blockedText = (b: BlockedState) => {
    const sb = t.control.statusBlocked;
    if (b.status === 'won') return sb.won(b.game, b.roundName);
    if (b.status === 'forfeited') return b.current ? sb.forfeitedHere(b.roundName) : sb.forfeitedSeries(b.game, b.roundName);
    return sb.excluded(t.control.exclSources[b.source] ?? b.source) + (b.reason ? ` · ${b.reason}` : '');
  };
  const statusText = (r: CheckResult) => {
    switch (r.status) {
      case 'win': return t.control.statusWin;
      case 'pending': return t.control.statusPending(r.missing ?? 0);
      case 'forged': return t.control.statusForged;
      case 'wonEarlier': return t.control.statusEarlier(cfg.rounds[r.earlierRound ?? 0]?.name ?? '');
      case 'blocked': return blockedText(r.blocked!);
      default: return t.control.statusNotFound;
    }
  };

  const showOnScreen = (r: CheckResult) => {
    if (!r.card) return;
    // showing an unrevealed winner IS revealing it: go through the reveal sequence (and mark it revealed)
    if (pending.some((w) => w.cardNo === r.cardNo)) {
      reveal([r.cardNo]);
      return;
    }
    const pc = publicCard(r.cardNo, game.currentRound);
    if (!pc) return;
    setLive((l) => ({ ...l, showCard: { seq: Date.now(), card: pc, status: `${t.display.card} ${formatCardNo(r.cardNo)} — ${statusText(r)}`, ok: r.status === 'win' } }));
  };

  const winnersAlert = alertList.length > 0 && (
    <div className="winners-alert">
      <div className="winners-alert-text">{t.control.winnersFound(alertList.length, alertList.map((w) => formatCardNo(w.cardNo)).join(', '))}</div>
      <div className="row gap-s">
        <button className="btn btn-primary btn-lg" onClick={() => reveal(pending.map((w) => w.cardNo))}>{t.control.reveal}</button>
        <button className="btn btn-lg" onClick={() => setDismissed(new Set([...dismissed, ...alertList.map((w) => `${w.round}:${w.cardNo}`)]))}>{t.control.notYet}</button>
      </div>
      <div className="row gap-s wrap">
        {alertList.map((w) => (
          <button key={w.cardNo} className="btn btn-s" onClick={() => setForfeiting(w)}>{t.control.forfeit} {formatCardNo(w.cardNo)}</button>
        ))}
      </div>
    </div>
  );

  const coreButtons = (
    <>
      <button className="btn btn-primary draw-btn" disabled={drawDisabled} onClick={draw} title="Space">
        {drawLabel}
      </button>
      <div className="row gap-s batch-row">
        <span className="dim small">{t.control.batch}</span>
        <button className="btn btn-s" disabled={batchSize <= 1} onClick={() => setS({ batchSize: batchSize - 1 })} aria-label="-">−</button>
        <b className="batch-n">{batchSize}</b>
        <button className="btn btn-s" disabled={batchSize >= MAX_BATCH} onClick={() => setS({ batchSize: batchSize + 1 })} aria-label="+">+</button>
        <span className="dim small">{t.common.balls}</span>
        <span className="dim small grow end-text">{t.control.batchInfo(Math.min(batchSize, ballsLeft), ballsLeft)}</span>
      </div>
      <div className="row gap-s">
        <button className="btn grow" disabled={!canUndoDraw || animating} onClick={undo} title="Ctrl+Z">↶ {t.control.undo}</button>
        <button className={`btn grow ${game.paused ? 'on' : ''}`} onClick={togglePause} title="P">{game.paused ? '▶ ' + t.control.resume : '❚❚ ' + t.control.pause}</button>
      </div>
    </>
  );

  const toolbar = (
    <div className="ctl-toolbar">
      <Link to="/" className="brand"><span className="brand-ball">B</span></Link>
      <button className="btn btn-s" onClick={() => window.open('/display', 'bingo-display', 'popup,width=1280,height=720')}>{t.control.openTv}</button>
      <button className="btn btn-s" onClick={() => { setPresenter(true); setBarOpen(false); }}>{t.control.presenter}</button>
      <button className={`btn btn-s ${live.rulesOpen ? 'on' : ''}`} onClick={() => setLive((l) => ({ ...l, rulesOpen: !l.rulesOpen }))}>{live.rulesOpen ? t.control.hideRules : t.control.rulesOnTv}</button>
      <span className="sep" />
      <button className={`btn btn-s ${settings.sound ? 'on' : ''}`} onClick={() => setS({ sound: !settings.sound })} title="M">{settings.sound ? '🔊' : '🔇'} {t.control.sound}</button>
      <input className="vol" type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => setS({ volume: parseFloat(e.target.value) })} aria-label={t.control.volume} />
      <button className={`btn btn-s ${settings.voice && thaiVoice ? 'on' : ''}`} disabled={!thaiVoice} title={thaiVoice ? '' : t.control.noVoice} onClick={() => setS({ voice: !settings.voice })}>🗣 {t.control.voice}</button>
      <select value={settings.speed} onChange={(e) => setS({ speed: e.target.value as typeof settings.speed })} aria-label={t.control.speed}>
        {(['fast', 'normal', 'max'] as const).map((s) => <option key={s} value={s}>{t.control.speeds[s]}</option>)}
      </select>
      <select value={settings.drawAnim} onChange={(e) => setS({ drawAnim: e.target.value as typeof settings.drawAnim })} aria-label={t.control.drawAnim} title={t.control.drawAnim}>
        {(['hdd', 'classic'] as const).map((s) => <option key={s} value={s}>🎞 {t.control.drawAnims[s]}</option>)}
      </select>
      <select value={settings.themeId} onChange={(e) => setS({ themeId: e.target.value })} aria-label={t.control.theme}>
        {THEMES.map((th) => <option key={th.id} value={th.id}>{th.name}</option>)}
      </select>
      <span className="grow" />
      {series && <span className="series-badge">{t.control.gameOfSeries(series.index + 1, series.planned)}</span>}
      <SetCodeBadge code={game.frozen?.setCode} small />
      {game.status === 'finished' && game.frozen && (
        <button className="btn btn-s" onClick={() => setRestartOpen(true)}>↻ {t.cardSet.restart}</button>
      )}
      <WinnersExportButton game={game} />
      <button className="btn btn-s" onClick={() => exportBackup(game)}>{t.control.exportBackup}</button>
      <button className="btn btn-s" onClick={() => setLogOpen(true)}>{t.control.log}</button>
      {series ? (
        <button className="btn btn-s btn-danger" disabled={game.status === 'finished'} onClick={() => confirm.ask(t.control.confirmEndSeries(series.index + 1), () => dispatch({ type: 'END_GAME' }))}>{t.control.endGameSeries}</button>
      ) : (
        <button className="btn btn-s btn-danger" disabled={game.status === 'finished'} onClick={() => confirm.ask(t.control.confirmEnd, () => dispatch({ type: 'END_GAME' }))}>{t.control.endGame}</button>
      )}
      <button className="btn btn-s" onClick={() => setHelpOpen(true)} title="?">?</button>
    </div>
  );

  const checker = (
    <div className="panel ctl-checker">
      <h3>{t.control.checker}</h3>
      <form
        className="row gap-s"
        onSubmit={(e) => {
          e.preventDefault();
          const p = parseCardInput(checkInput);
          setChecked(p.no === null ? { no: -1, code: '' } : { no: p.no, code: p.code });
        }}
      >
        <input ref={checkRef} className="grow" placeholder={t.control.checkerPlaceholder} value={checkInput} onChange={(e) => setCheckInput(e.target.value)} />
        <button className="btn btn-primary" type="submit">{t.control.check}</button>
      </form>
      {checkResult && (
        <div className={`check-result st-${checkResult.status}`}>
          <div className="check-status">{statusText(checkResult)}</div>
          {checkResult.codeOk === undefined && checkResult.card && checkResult.status !== 'forged' && <div className="dim small">{t.control.noCode} ({t.display.card} {formatCardNo(checkResult.cardNo)}: {cardCode(game, checkResult.card)})</div>}
          {checkResult.card && (
            <>
              <div className="check-card">
                <CardView cfg={cfg} card={checkResult.card} code={cardCode(game, checkResult.card)} drawn={drawnSet} highlight={checkResult.winCells} showMeta={false} />
              </div>
              <div className="row gap-s wrap">
                {live.showCard?.card.no === checkResult.cardNo ? (
                  <button className="btn" onClick={() => setLive((l) => ({ ...l, showCard: null }))}>{t.control.hideFromScreen}</button>
                ) : (
                  <button className="btn" onClick={() => showOnScreen(checkResult)}>{t.control.showOnScreen}</button>
                )}
                {checkResult.status === 'win' && !roundWinners.some((w) => w.cardNo === checkResult.cardNo) && (
                  <button className="btn btn-primary" onClick={() => dispatch({ type: 'ADD_WINNERS', winners: [checkResult.cardNo] })}>{t.control.addAsWinner}</button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  if (presenter) {
    return (
      <div className="presenter">
        <Stage ps={ps} interactive={false} />
        {!barOpen && (
          <button className="presenter-handle" onClick={() => setBarOpen(true)} title="H">☰</button>
        )}
        {barOpen && (
          <div className="presenter-bar">
            <div className="presenter-bar-main">
              <div className="col gap-s pb-draw">{coreButtons}</div>
              <div className="col gap-s">
                <div><b>{round?.name}</b> · {t.control.drawnCount(game.draws.length, total)}</div>
                <div className="row gap-s wrap">
                  <button className="btn" disabled={!nextRound} onClick={goNextRound}>{t.control.nextRound}</button>
                  {live.reveal && <button className="btn" onClick={() => setLive((l) => ({ ...l, reveal: null }))}>{t.control.closeReveal}</button>}
                  {live.showCard && <button className="btn" onClick={() => setLive((l) => ({ ...l, showCard: null }))}>{t.control.hideFromScreen}</button>}
                  <button className="btn" onClick={() => setLive((l) => ({ ...l, rulesOpen: !l.rulesOpen }))}>{t.control.rules}</button>
                </div>
                {winnersAlert}
                {pending.length > 0 && alertList.length === 0 && (
                  <button className="btn btn-primary" onClick={() => reveal(pending.map((w) => w.cardNo))}>{t.control.reveal} ({pending.map((w) => formatCardNo(w.cardNo)).join(', ')})</button>
                )}
              </div>
              <div className="pb-checker">{checker}</div>
            </div>
            <div className="row gap-s end">
              <button className="btn btn-s" onClick={() => setBarOpen(false)}>{t.control.hideBar}</button>
              <button className="btn btn-s" onClick={() => setPresenter(false)}>{t.control.exitPresenter}</button>
            </div>
          </div>
        )}
        {confirm.node}
      </div>
    );
  }

  return (
    <div className="control">
      {toolbar}
      <main className="ctl-main">
        <section className="panel ctl-draw">
          {coreButtons}
          <div className="ctl-latest">
            {latestBatch.length > 1 ? (
              <div className="ctl-latest-batch">{latestBatch.map((v) => <Ball key={v} cfg={cfg} value={v} size={latestBatch.length > 4 ? 52 : 76} pulse={!animating} />)}</div>
            ) : latest !== undefined ? <Ball cfg={cfg} value={latest} size={168} pulse={!animating} /> : <div className="ctl-latest-empty">{t.display.waitingFirst}</div>}
            <div>
              <div className="dim small">{t.control.latest}</div>
              <div className="ctl-latest-label">{latestBatch.length > 1 ? latestBatch.map((v) => ballLabel(cfg, v)).join(', ') : latest !== undefined ? ballLabel(cfg, latest) : '—'}</div>
              <div className="ctl-count">{t.control.drawnCount(game.draws.length, total)}</div>
            </div>
          </div>
          <div className="row between">
            <span className="dim small">{t.control.history}</span>
            <button className="btn btn-s" onClick={() => setHistoryOpen(true)}>{t.control.showAll}</button>
          </div>
          <div className="ctl-history">
            {game.draws.slice(-24).reverse().map((v, i) => (
              <Ball key={v} cfg={cfg} value={v} size={i === 0 ? 54 : 46} />
            ))}
          </div>
        </section>

        <section className="ctl-mid">
          {series && game.status === 'finished' && (
            <div className="panel ctl-series">
              <h3>{t.control.summaryTitle(series.index + 1)}</h3>
              {game.finishedBy === 'quota' && <div className="notice">{t.control.allRoundsFilled}</div>}
              {pendingAll.length > 0 && <div className="notice warn">{t.control.unrevealedLeft(pendingAll.length)}</div>}
              <div className="small">
                🏆 {game.winners.length} · {t.control.forfeited} {(game.forfeits ?? []).length} · {t.control.eligibleNext(nextElig.eligible, nextElig.total)}
              </div>
              <label className="field">
                <span>{t.control.transitionMsg}</span>
                <textarea rows={2} value={series.message} onChange={(e) => dispatch({ type: 'SET_SERIES_MESSAGE', message: e.target.value })} />
              </label>
              <div className="row gap-s wrap">
                <button className="btn btn-primary btn-lg" onClick={nextGame}>
                  {series.index + 1 >= series.planned ? `+ ${t.control.addGame}` : t.control.nextGame}
                </button>
                <WinnersExportButton game={game} className="btn" />
                <button className="btn" onClick={() => setAllGamesOpen(true)}>{t.control.allGames}</button>
              </div>
            </div>
          )}
          {series && game.status === 'ready' && series.index > 0 && (
            <div className="panel ctl-series">
              <h3>{t.control.gameOfSeries(series.index + 1, series.planned)}</h3>
              <div className="small">{t.control.eligible(elig.eligible, elig.total)}</div>
              <div className="row gap-s wrap">
                {canEditSeriesRounds(game) && <button className="btn" onClick={() => setRoundsOpen(true)}>{t.control.editRounds}</button>}
                {live.transition ? (
                  <button className="btn" onClick={() => setLive((l) => ({ ...l, transition: null }))}>{t.control.hideTransition}</button>
                ) : (
                  <button className="btn" onClick={() => showTransition(game)}>{t.control.showTransition}</button>
                )}
                {canUndoNextGame(game) && (
                  <button className="btn" onClick={() => confirm.ask(t.control.confirmUndoNextGame(series.index), () => { dispatch({ type: 'UNDO_NEXT_GAME' }); setLive((l) => ({ ...l, transition: null })); })}>{t.control.undoNextGame(series.index)}</button>
                )}
              </div>
            </div>
          )}
          <div className="panel ctl-round">
            <div className="ctl-round-main">
              <div>
                <div className="dim small">{t.control.round} ({game.currentRound + 1}/{cfg.rounds.length})</div>
                <div className="ctl-round-name">{round?.name}</div>
                <div className="ctl-prize">🏆 {round?.prize || '—'} · {roundWinners.length}/{round?.winnersWanted} {t.common.cards}</div>
                {ps && <div className="dim small">{ps.rounds[game.currentRound]?.patternName}</div>}
              </div>
              {ps && <PatternGrid size={cfg.size} cells={ps.rounds[game.currentRound]?.cells ?? []} className="ctl-pgrid" />}
            </div>
            <div className="row between gap-s">
              <span className="dim small">{t.control.nextRoundLabel}: {nextRound ? nextRound.name : t.control.lastRound}</span>
              <button className={`btn ${roundComplete ? 'btn-primary' : ''}`} disabled={!nextRound} onClick={goNextRound} title="N">{t.control.nextRound}</button>
            </div>
            {roundComplete && <div className="notice">{t.control.roundComplete}</div>}
          </div>

          {winnersAlert}

          <div className="panel ctl-winners">
            <h3>{t.control.winners}</h3>
            {cfg.rounds.map((r, i) => {
              const ws = game.winners.filter((w) => w.round === i);
              const ff = (game.forfeits ?? []).filter((f) => f.round === i);
              return (
                <div key={r.id} className={`ctl-wround ${i === game.currentRound ? 'cur' : ''}`}>
                  <span className="ctl-wround-name">{r.name}</span>
                  <span className="ctl-wcards">
                    {ws.length === 0 && ff.length === 0 ? <span className="dim">—</span> : ws.map((w) => (
                      <span key={w.cardNo} className="wchip-wrap">
                        <button className={`wchip ${w.revealed ? 'revealed' : ''}`} title={w.revealed ? t.control.revealed : ''} onClick={() => { setCheckInput(String(w.cardNo)); setChecked({ no: w.cardNo, code: engine.cardByNo(w.cardNo) ? cardCode(game, engine.cardByNo(w.cardNo)!) : '' }); }}>
                          {formatCardNo(w.cardNo)} <small>{t.common.draw} {w.atDraw}</small>
                        </button>
                        {!w.revealed && <button className="wchip-act" onClick={() => reveal([w.cardNo], i)} title={t.control.reveal}>📺</button>}
                        <button className="wchip-act" onClick={() => setForfeiting(w)} title={t.control.forfeit}>{t.control.forfeit}</button>
                      </span>
                    ))}
                    {ff.map((f) => (
                      <span key={'f' + f.cardNo} className="wchip-wrap">
                        <span className="wchip forfeited" title={f.reason}>{formatCardNo(f.cardNo)} <small>{t.control.forfeited} · {f.shownOnScreen ? t.control.shown : t.control.hidden}{f.scope === 'series' ? ' · ⛔' : ''}</small></span>
                        {canUndoForfeit(game, f) && <button className="wchip-act" onClick={() => dispatch({ type: 'UNDO_FORFEIT', round: f.round, cardNo: f.cardNo })}>{t.control.undoForfeit}</button>}
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
            <div className="row gap-s wrap">
              {pending.length > 0 && <button className="btn btn-primary" onClick={() => reveal(pending.map((w) => w.cardNo))} title="R">{t.control.reveal} ({pending.length})</button>}
              {live.reveal && <button className="btn" onClick={() => setLive((l) => ({ ...l, reveal: null }))}>{t.control.closeReveal}</button>}
              {series && <button className="btn" onClick={() => setAllGamesOpen(true)}>{t.control.allGames}</button>}
            </div>
          </div>

          <div className="panel ctl-suspense">
            <div className="row between"><h3>{t.control.suspense}</h3><span className="dim small">{t.control.eligible(elig.eligible, elig.total)}</span></div>
            <div className="row gap">
              <div className="stat"><b>{roundComplete ? 0 : away?.oneAway ?? 0}</b><span>{t.control.oneAway}</span></div>
              <div className="stat"><b>{roundComplete ? 0 : away?.twoAway ?? 0}</b><span>{t.control.twoAway}</span></div>
            </div>
          </div>
        </section>

        <section className="ctl-right">
          {checker}
          {((game.exclusions ?? []).length > 0 || game.draws.length === 0) && game.status !== 'finished' && <ExclusionsPanel game={game} />}
        </section>
      </main>

      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title={`${t.control.history} — ${t.control.drawnCount(game.draws.length, total)}`} wide>
        <div className="history-all">
          {game.draws.map((v, i) => (
            <div key={v} className="history-item"><span className="dim small">{i + 1}</span><Ball cfg={cfg} value={v} size={58} /></div>
          ))}
        </div>
      </Modal>
      <Modal open={logOpen} onClose={() => setLogOpen(false)} title={t.control.log} wide>
        <table className="log-table">
          <tbody>
            {game.log.slice().reverse().map((l, i) => (
              <tr key={i}><td className="dim">{new Date(l.t).toLocaleTimeString('th-TH')}</td><td>{l.type}</td><td>{l.detail}</td></tr>
            ))}
          </tbody>
        </table>
      </Modal>
      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title={t.control.shortcuts}>
        <table className="keys-table">
          <tbody>
            {t.control.keys.map(([k, d]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{d}</td></tr>)}
          </tbody>
        </table>
      </Modal>
      <Modal open={allGamesOpen} onClose={() => setAllGamesOpen(false)} title={t.control.allGames} wide>
        <SeriesHistory game={game} />
      </Modal>
      {roundsOpen && <RoundsEditor game={game} onClose={() => setRoundsOpen(false)} />}
      {forfeiting && (
        <ForfeitDialog winner={forfeiting} roundName={cfg.rounds[forfeiting.round]?.name ?? ''} series={!!series} onClose={() => setForfeiting(null)} onConfirm={(c) => doForfeit(forfeiting, c)} />
      )}
      {restartOpen && game.frozen && (
        <RestartDialog
          name={game.label || cfg.eventName}
          code={game.frozen.setCode}
          series={!!series}
          onClose={() => setRestartOpen(false)}
          onConfirm={(carry) => { dispatch({ type: 'RESTART_SAME_CARDS', carryWinners: carry }); setRestartOpen(false); setLive({ reveal: null, showCard: null, rulesOpen: false }); }}
        />
      )}
      {confirm.node}
    </div>
  );
}
