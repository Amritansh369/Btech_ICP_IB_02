import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import {
  explainMove,
  getGame,
  getGameAnalysis,
  hasAuthToken,
  saveGameAnalysis,
} from '../api.js';
import Board from '../components/board/Board.jsx';
import MoveList from '../components/movelist/MoveList.jsx';
import EvalBar from '../components/review/EvalBar.jsx';
import EvalGraph from '../components/review/EvalGraph.jsx';
import {
  CLASSIFICATION_META,
  CLASSIFICATION_ORDER,
} from '../components/review/classificationMeta.js';
import { useEngine } from '../hooks/useEngine.js';
import { analyseGame } from '../review/analyseGame.js';

const EXPLAINABLE = new Set(['Inaccuracy', 'Mistake', 'Blunder']);

function buildPositionsFromGame(game) {
  const chess = new Chess();
  if (game?.pgn) {
    chess.loadPgn(game.pgn);
  } else if (Array.isArray(game?.moves)) {
    for (const m of game.moves) chess.move(m.san);
  }

  const history = chess.history({ verbose: true });
  const startFen = chess.getHeaders().FEN;
  const replay = startFen ? new Chess(startFen) : new Chess();

  const findCheckSquare = (c) => {
    if (!c.inCheck()) return null;
    const board = c.board();
    for (let r = 0; r < 8; r += 1) {
      for (let col = 0; col < 8; col += 1) {
        const sq = board[r][col];
        if (sq && sq.type === 'k' && sq.color === c.turn()) {
          return `${'abcdefgh'[col]}${8 - r}`;
        }
      }
    }
    return null;
  };

  const positions = [
    {
      fen: replay.fen(),
      lastMove: null,
      checkSquare: findCheckSquare(replay),
      san: '',
      turn: replay.turn(),
    },
  ];

  for (const h of history) {
    const move = replay.move({ from: h.from, to: h.to, promotion: h.promotion });
    positions.push({
      fen: replay.fen(),
      lastMove: { from: move.from, to: move.to },
      checkSquare: findCheckSquare(replay),
      san: move.san,
      turn: move.color,
    });
  }

  return { positions, pgn: chess.pgn() };
}

function uciToArrow(uci, color = '#10b981') {
  if (!uci || uci.length < 4) return null;
  return [uci.slice(0, 2), uci.slice(2, 4), color];
}

function uciToSan(fenBefore, uci) {
  if (!fenBefore || !uci) return uci || '';
  try {
    const c = new Chess(fenBefore);
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
    return m?.san || uci;
  } catch {
    return uci;
  }
}

function formatPlayerName(player, aiLevel, colour) {
  if (player && typeof player === 'object' && player.name) return player.name;
  if (!player && aiLevel != null) return `Stockfish (L${aiLevel})`;
  return colour === 'w' ? 'White' : 'Black';
}

export default function Review() {
  const { id } = useParams();
  const { analyse, cancel } = useEngine();

  const [game, setGame] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [activePly, setActivePly] = useState(0);
  const [orientation, setOrientation] = useState('white');
  const [showBeforeCompare, setShowBeforeCompare] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [progress, setProgress] = useState(null);

  const [coachMap, setCoachMap] = useState({});
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState(null);

  const abortRef = useRef(null);

  useEffect(() => {
    let active = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    async function load() {
      setLoading(true);
      setError(null);
      setProgress(null);
      setAnalysis(null);
      setActivePly(0);
      setCoachMap({});
      setCoachError(null);

      try {
        const gameData = await getGame(id);
        const loadedGame = gameData.game || gameData;
        if (!active) return;
        setGame(loadedGame);
        setLoading(false);

        try {
          const cachedData = await getGameAnalysis(id);
          const cached = cachedData.analysis || cachedData;
          if (!active) return;
          setAnalysis(cached);
          return;
        } catch (err) {
          if (err.status && err.status !== 404) {
            throw err;
          }
        }

        const { pgn } = buildPositionsFromGame(loadedGame);
        if (!pgn) {
          setError('This game has no moves to analyse.');
          return;
        }

        const computed = await analyseGame({
          pgn,
          analyse,
          cancel,
          depth: 12,
          signal: controller.signal,
          onProgress: (p) => {
            if (active) setProgress(p);
          },
        });

        if (!active) return;
        setAnalysis(computed);
        setProgress(null);

        if (hasAuthToken()) {
          try {
            await saveGameAnalysis(id, {
              depth: computed.depth,
              plies: computed.plies.map(({ fen, played, best, pv, evalBefore, evalAfter, classification }) => ({
                fen,
                played,
                best,
                pv,
                evalBefore,
                evalAfter,
                classification,
              })),
              accuracy: computed.accuracy,
            });
          } catch {
            // Non-participants or unauthenticated viewers keep the local analysis in state
          }
        }
      } catch (err) {
        if (!active || err?.cancelled || err?.name === 'AbortError') return;
        setLoading(false);
        setProgress(null);
        setError(err?.message || 'Failed to load game review');
      }
    }

    load();

    return () => {
      active = false;
      controller.abort();
      cancel();
    };
  }, [id, analyse, cancel]);

  const { positions } = useMemo(() => {
    if (!game) return { positions: [{ fen: new Chess().fen(), lastMove: null, checkSquare: null }] };
    return buildPositionsFromGame(game);
  }, [game]);

  const enrichedPlies = useMemo(() => {
    const rawPlies = analysis?.plies || [];
    return rawPlies.map((ply, idx) => ({
      ...ply,
      san: ply.san || positions[idx + 1]?.san || uciToSan(ply.fen, ply.played),
      bestSan: uciToSan(ply.fen, ply.best),
      turn: positions[idx + 1]?.turn || (idx % 2 === 0 ? 'w' : 'b'),
    }));
  }, [analysis, positions]);

  const maxPly = positions.length - 1;

  // Keyboard navigation (Left / Right / Home / End)
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActivePly((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActivePly((p) => Math.min(maxPly, p + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActivePly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setActivePly(maxPly);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maxPly]);

  useEffect(() => {
    setCoachError(null);
  }, [activePly]);

  const selectedPlyData = activePly > 0 ? enrichedPlies[activePly - 1] : null;
  const displayPos =
    showBeforeCompare && activePly > 0
      ? positions[activePly - 1]
      : positions[activePly] || positions[0];

  const evalForBar = useMemo(() => {
    if (!enrichedPlies.length) return { cp: 0, mate: null };
    if (activePly === 0) return enrichedPlies[0].evalBefore;
    if (showBeforeCompare) return enrichedPlies[activePly - 1]?.evalBefore;
    return enrichedPlies[activePly - 1]?.evalAfter;
  }, [enrichedPlies, activePly, showBeforeCompare]);

  const boardArrows = useMemo(() => {
    const arrows = [];
    if (showBeforeCompare && selectedPlyData) {
      const bestArr = uciToArrow(selectedPlyData.best, '#10b981');
      const playedArr = uciToArrow(selectedPlyData.played, '#E5484D');
      if (bestArr) arrows.push(bestArr);
      if (playedArr && selectedPlyData.played !== selectedPlyData.best) arrows.push(playedArr);
      return arrows;
    }
    const nextPly = enrichedPlies[activePly];
    if (nextPly?.best) {
      const bestArr = uciToArrow(nextPly.best, '#10b981');
      if (bestArr) arrows.push(bestArr);
    } else if (selectedPlyData?.best && activePly === maxPly) {
      // Final move fallback: nothing further to move from terminal position
    }
    return arrows;
  }, [showBeforeCompare, selectedPlyData, enrichedPlies, activePly, maxPly]);

  const classificationCounts = useMemo(() => {
    const makeEmpty = () =>
      Object.fromEntries(CLASSIFICATION_ORDER.map((k) => [k, 0]));
    const counts = { w: makeEmpty(), b: makeEmpty() };
    for (const ply of enrichedPlies) {
      if (counts[ply.turn]?.[ply.classification] !== undefined) {
        counts[ply.turn][ply.classification] += 1;
      }
    }
    return counts;
  }, [enrichedPlies]);

  const handleExplain = useCallback(async () => {
    if (!selectedPlyData) return;
    if (coachMap[activePly]) return;
    setCoachLoading(true);
    setCoachError(null);
    try {
      const data = await explainMove({
        fenBefore: selectedPlyData.fen,
        played: selectedPlyData.played,
        best: selectedPlyData.best,
        pv: selectedPlyData.pv || [],
        evalBefore: selectedPlyData.evalBefore,
        evalAfter: selectedPlyData.evalAfter,
      });
      setCoachMap((prev) => ({ ...prev, [activePly]: data.explanation }));
    } catch (err) {
      if (err.status === 401) {
        setCoachError('Please log in to ask the AI coach.');
      } else {
        setCoachError(err?.message || 'Could not generate explanation');
      }
    } finally {
      setCoachLoading(false);
    }
  }, [selectedPlyData, activePly, coachMap]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#161512] text-[#EEEED2] flex items-center justify-center p-6">
        <div className="text-sm text-neutral-300">Loading game review...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#161512] text-[#EEEED2] flex flex-col items-center justify-center gap-3 p-6">
        <div className="rounded bg-[#E5484D]/15 border border-[#E5484D]/40 px-4 py-3 text-sm text-[#E5484D]">
          {error}
        </div>
        <Link to="/play/ai" className="text-xs text-[#F5A524] hover:underline">
          Back to Play vs AI
        </Link>
      </div>
    );
  }

  const moveListItems =
    enrichedPlies.length > 0
      ? enrichedPlies
      : positions.slice(1).map((p) => ({ san: p.san }));

  const pct = progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;
  const selectedMeta = selectedPlyData?.classification
    ? CLASSIFICATION_META[selectedPlyData.classification]
    : null;
  const canExplain = selectedPlyData && EXPLAINABLE.has(selectedPlyData.classification);
  const coachText = coachMap[activePly];

  return (
    <div className="min-h-screen bg-[#161512] text-[#EEEED2] px-4 py-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold">Game Review</h1>
            <p className="text-xs text-neutral-400">
              {formatPlayerName(game?.white, game?.aiLevel, 'w')} vs{' '}
              {formatPlayerName(game?.black, game?.aiLevel, 'b')} · {game?.result || '*'} (
              {game?.reason || game?.status})
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
              className="rounded bg-[#262421] px-3 py-1.5 text-xs font-medium border border-white/10 hover:bg-white/10"
            >
              Flip Board
            </button>
            <Link
              to="/play/ai"
              className="rounded bg-[#F5A524] px-3 py-1.5 text-xs font-semibold text-[#161512] hover:brightness-110"
            >
              Play vs AI
            </Link>
          </div>
        </div>

        {progress && (
          <div className="rounded-lg bg-[#262421] border border-[#F5A524]/30 p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#F5A524] font-medium">
                Analysing with Stockfish WASM...
              </span>
              <span className="font-mono text-neutral-300">
                Ply {progress.current} / {progress.total} ({pct}%)
              </span>
            </div>
            <div className="h-2 w-full rounded bg-[#161512] overflow-hidden">
              <div
                className="h-full bg-[#F5A524] transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[auto_minmax(300px,560px)_1fr] gap-4 items-start">
          {/* Eval bar */}
          <div className="hidden lg:flex h-[560px]">
            <EvalBar evalVal={evalForBar} orientation={orientation} />
          </div>

          {/* Board + Eval Graph + Controls */}
          <div className="flex flex-col gap-3">
            <div className="flex gap-2 items-stretch">
              <div className="flex lg:hidden">
                <EvalBar evalVal={evalForBar} orientation={orientation} />
              </div>
              <Board
                id="review-board"
                position={displayPos.fen}
                orientation={orientation}
                readOnly
                lastMove={displayPos.lastMove}
                checkSquare={displayPos.checkSquare}
                arrows={boardArrows}
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-lg bg-[#262421] p-2 border border-white/10">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActivePly(0)}
                  disabled={activePly === 0}
                  className="rounded bg-[#161512] px-2.5 py-1 text-xs font-mono disabled:opacity-40 hover:bg-white/10"
                >
                  |&lt;
                </button>
                <button
                  type="button"
                  onClick={() => setActivePly((p) => Math.max(0, p - 1))}
                  disabled={activePly === 0}
                  className="rounded bg-[#161512] px-2.5 py-1 text-xs font-mono disabled:opacity-40 hover:bg-white/10"
                >
                  &lt;
                </button>
                <button
                  type="button"
                  onClick={() => setActivePly((p) => Math.min(maxPly, p + 1))}
                  disabled={activePly >= maxPly}
                  className="rounded bg-[#161512] px-2.5 py-1 text-xs font-mono disabled:opacity-40 hover:bg-white/10"
                >
                  &gt;
                </button>
                <button
                  type="button"
                  onClick={() => setActivePly(maxPly)}
                  disabled={activePly >= maxPly}
                  className="rounded bg-[#161512] px-2.5 py-1 text-xs font-mono disabled:opacity-40 hover:bg-white/10"
                >
                  &gt;|
                </button>
              </div>
              <div className="text-xs font-mono text-neutral-400">
                Ply {activePly} / {maxPly}
              </div>
              {selectedPlyData && (
                <button
                  type="button"
                  onClick={() => setShowBeforeCompare((v) => !v)}
                  className={`rounded px-2.5 py-1 text-xs font-medium border transition ${
                    showBeforeCompare
                      ? 'bg-[#F5A524]/20 border-[#F5A524] text-[#F5A524]'
                      : 'bg-[#161512] border-white/10 text-neutral-300 hover:bg-white/10'
                  }`}
                >
                  {showBeforeCompare ? 'Showing Best vs Played' : 'Compare Best Move'}
                </button>
              )}
            </div>

            {enrichedPlies.length > 0 && (
              <EvalGraph
                plies={enrichedPlies}
                activePly={activePly}
                onSelectPly={(p) => setActivePly(p)}
              />
            )}
          </div>

          {/* Right column: Accuracy, Selected move + Coach, MoveList, Classification summary */}
          <div className="flex flex-col gap-4">
            {analysis?.accuracy && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-[#262421] p-3 border border-white/10">
                  <div className="text-xs text-neutral-400">White Accuracy</div>
                  <div className="text-2xl font-bold font-mono text-[#EEEED2]">
                    {analysis.accuracy.w.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-lg bg-[#262421] p-3 border border-white/10">
                  <div className="text-xs text-neutral-400">Black Accuracy</div>
                  <div className="text-2xl font-bold font-mono text-[#EEEED2]">
                    {analysis.accuracy.b.toFixed(1)}%
                  </div>
                </div>
              </div>
            )}

            {selectedPlyData && (
              <div className="rounded-lg bg-[#262421] p-4 border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold">{selectedPlyData.san}</span>
                    {selectedMeta && (
                      <span
                        className={`rounded border px-2 py-0.5 text-xs font-semibold ${selectedMeta.badgeClass}`}
                      >
                        {selectedMeta.symbol} {selectedMeta.label}
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono text-neutral-400">
                    Best: <strong className="text-emerald-300">{selectedPlyData.bestSan}</strong>
                  </span>
                </div>

                {canExplain && (
                  <div className="pt-1 space-y-2">
                    <button
                      type="button"
                      onClick={handleExplain}
                      disabled={coachLoading}
                      className="rounded bg-[#F5A524] px-3 py-1.5 text-xs font-semibold text-[#161512] hover:brightness-110 disabled:opacity-50"
                    >
                      {coachLoading ? 'Asking Coach...' : 'Explain this move'}
                    </button>

                    {coachText && (
                      <div className="rounded bg-[#161512] border border-[#F5A524]/30 p-3 text-xs leading-relaxed text-neutral-200">
                        {coachText}
                      </div>
                    )}
                    {coachError && (
                      <div className="rounded bg-[#E5484D]/15 border border-[#E5484D]/40 p-2.5 text-xs text-[#E5484D]">
                        {coachError}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-lg bg-[#262421] p-4 border border-white/10">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-sm font-semibold">Move List</h2>
                <span className="text-xs text-neutral-400">Use &larr; / &rarr; keys</span>
              </div>
              <MoveList
                moves={moveListItems}
                activePly={activePly}
                onSelectPly={(p) => setActivePly(p)}
              />
            </div>

            {enrichedPlies.length > 0 && (
              <div className="rounded-lg bg-[#262421] p-4 border border-white/10">
                <h2 className="text-sm font-semibold mb-2">Move Quality Breakdown</h2>
                <div className="space-y-1.5 text-xs">
                  {CLASSIFICATION_ORDER.map((cls) => {
                    const meta = CLASSIFICATION_META[cls];
                    return (
                      <div key={cls} className="grid grid-cols-[1fr_3rem_3rem] items-center">
                        <span className="flex items-center gap-1.5">
                          <span
                            className="inline-block h-2 w-2 rounded-full"
                            style={{ backgroundColor: meta.dotColor }}
                          />
                          <span>{meta.label}</span>
                        </span>
                        <span className="text-right font-mono text-neutral-200">
                          {classificationCounts.w[cls]}
                        </span>
                        <span className="text-right font-mono text-neutral-400">
                          {classificationCounts.b[cls]}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
