import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import {
  AI_LEVELS,
  AI_TIME_CONTROLS,
  getAiLevel,
  getThinkDelayMs,
} from '../config/aiLevels.js';
import { useEngine } from '../hooks/useEngine.js';

function detectLocalGameEnd(chess) {
  if (chess.isCheckmate()) {
    return {
      result: chess.turn() === 'w' ? '0-1' : '1-0',
      reason: 'CHECKMATE',
    };
  }
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'STALEMATE' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'INSUFFICIENT' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'THREEFOLD' };
  if (chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'FIFTY_MOVE' };
  return null;
}

function formatClock(ms) {
  const safe = Math.max(0, ms);
  if (safe < 10_000) {
    return `${(safe / 1000).toFixed(1)}s`;
  }
  const totalSec = Math.ceil(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function resolveColour(choice) {
  if (choice === 'w' || choice === 'b') return choice;
  return Math.random() < 0.5 ? 'w' : 'b';
}

function getTimeControlConfig(tcValue) {
  return AI_TIME_CONTROLS.find((tc) => tc.value === tcValue) || AI_TIME_CONTROLS[1];
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export default function PlayAI() {
  const { analyse, cancel, isThinking } = useEngine();

  const [selectedLevel, setSelectedLevel] = useState(4);
  const [colourChoice, setColourChoice] = useState('w');
  const [timeControl, setTimeControl] = useState('3+2');

  const [playerColour, setPlayerColour] = useState('w');
  const [activeLevel, setActiveLevel] = useState(4);
  const [activeTimeControl, setActiveTimeControl] = useState('3+2');

  const chessRef = useRef(new Chess());
  const sessionIdRef = useRef(1);

  const [fen, setFen] = useState(() => chessRef.current.fen());
  const [turn, setTurn] = useState('w');
  const [moves, setMoves] = useState([]);
  const [lastMove, setLastMove] = useState(null);
  const [clocks, setClocks] = useState({ w: 180_000, b: 180_000 });
  const [clockRunning, setClockRunning] = useState(false);
  const [gameOver, setGameOver] = useState(null);
  // Kept in state when the game ends; Phase 3 wires this to POST /api/v1/games/ai
  const [finishedGamePayload, setFinishedGamePayload] = useState(null);
  const [copiedPgn, setCopiedPgn] = useState(false);
  const [engineError, setEngineError] = useState(null);
  const [aiThinkingDelay, setAiThinkingDelay] = useState(false);

  const levelConfig = useMemo(() => getAiLevel(activeLevel), [activeLevel]);
  const setupLevelConfig = useMemo(() => getAiLevel(selectedLevel), [selectedLevel]);
  const tcConfig = useMemo(() => getTimeControlConfig(activeTimeControl), [activeTimeControl]);

  const finishLocalGame = useCallback(
    (outcome, colour, level, tc) => {
      cancel();
      setAiThinkingDelay(false);
      setClockRunning(false);

      const chess = chessRef.current;
      chess.header(
        'Event',
        'Gambit Arena AI Game',
        'White',
        colour === 'w' ? 'Player' : `Stockfish L${level}`,
        'Black',
        colour === 'b' ? 'Player' : `Stockfish L${level}`,
        'Result',
        outcome.result,
        'TimeControl',
        tc
      );

      const pgn = chess.pgn();
      setGameOver({ ...outcome, pgn });
      setFinishedGamePayload({
        pgn,
        aiLevel: level,
        colour,
        result: outcome.result,
        reason: outcome.reason,
        timeControl: tc,
      });
    },
    [cancel]
  );

  const startNewGame = useCallback(() => {
    cancel();
    sessionIdRef.current += 1;

    const nextColour = resolveColour(colourChoice);
    const nextTc = getTimeControlConfig(timeControl);
    const fresh = new Chess();
    chessRef.current = fresh;

    setPlayerColour(nextColour);
    setActiveLevel(selectedLevel);
    setActiveTimeControl(nextTc.value);
    setFen(fresh.fen());
    setTurn('w');
    setMoves([]);
    setLastMove(null);
    setClocks({ w: nextTc.baseMs, b: nextTc.baseMs });
    setClockRunning(false);
    setGameOver(null);
    setFinishedGamePayload(null);
    setCopiedPgn(false);
    setEngineError(null);
    setAiThinkingDelay(false);
  }, [cancel, colourChoice, selectedLevel, timeControl]);

  // Local chess clock tick (100ms resolution, stops cleanly when game ends).
  useEffect(() => {
    if (!clockRunning || gameOver) return undefined;

    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const elapsed = now - lastTick;
      lastTick = now;

      setClocks((prev) => {
        const activeSide = chessRef.current.turn();
        const nextVal = Math.max(0, prev[activeSide] - elapsed);
        const updated = { ...prev, [activeSide]: nextVal };
        if (nextVal <= 0) {
          const winnerResult = activeSide === 'w' ? '0-1' : '1-0';
          queueMicrotask(() => {
            finishLocalGame(
              { result: winnerResult, reason: 'TIMEOUT' },
              playerColour,
              activeLevel,
              activeTimeControl
            );
          });
        }
        return updated;
      });
    }, 100);

    return () => clearInterval(timer);
  }, [clockRunning, gameOver, finishLocalGame, playerColour, activeLevel, activeTimeControl]);

  const applyMoveOnBoard = useCallback(
    (moveInput) => {
      const chess = chessRef.current;
      let move = null;
      try {
        move = chess.move(moveInput);
      } catch {
        return false;
      }
      if (!move) return false;

      const mover = move.color;
      setFen(chess.fen());
      setTurn(chess.turn());
      setLastMove({ from: move.from, to: move.to });
      setMoves(chess.history());

      if (chess.history().length === 1) {
        setClockRunning(true);
      } else if (tcConfig.incMs > 0) {
        setClocks((prev) => ({
          ...prev,
          [mover]: prev[mover] + tcConfig.incMs,
        }));
      }

      const ended = detectLocalGameEnd(chess);
      if (ended) {
        finishLocalGame(ended, playerColour, activeLevel, activeTimeControl);
      }
      return true;
    },
    [tcConfig.incMs, finishLocalGame, playerColour, activeLevel, activeTimeControl]
  );

  // Trigger Stockfish WASM worker whenever it is the AI's turn.
  useEffect(() => {
    if (gameOver || turn === playerColour) return undefined;

    let cancelled = false;
    const sessionAtStart = sessionIdRef.current;
    const currentFen = chessRef.current.fen();

    async function runEngineMove() {
      setEngineError(null);
      setAiThinkingDelay(true);
      try {
        const delayMs = getThinkDelayMs(levelConfig);
        const [result] = await Promise.all([
          analyse(currentFen, {
            skill: levelConfig.skill,
            depth: levelConfig.depth,
            movetime: levelConfig.movetime,
          }),
          sleep(delayMs),
        ]);

        if (cancelled || sessionIdRef.current !== sessionAtStart) return;
        if (!result?.bestmove) {
          const fallbackEnd = detectLocalGameEnd(chessRef.current);
          if (fallbackEnd) {
            finishLocalGame(fallbackEnd, playerColour, activeLevel, activeTimeControl);
          }
          return;
        }

        const uci = result.bestmove;
        applyMoveOnBoard({
          from: uci.slice(0, 2),
          to: uci.slice(2, 4),
          promotion: uci[4] || undefined,
        });
      } catch (err) {
        if (!cancelled && !err?.cancelled && err?.name !== 'AbortError') {
          setEngineError(err?.message || 'Engine failed to compute move');
        }
      } finally {
        if (!cancelled) setAiThinkingDelay(false);
      }
    }

    runEngineMove();
    return () => {
      cancelled = true;
    };
  }, [
    fen,
    turn,
    playerColour,
    gameOver,
    levelConfig,
    analyse,
    applyMoveOnBoard,
    finishLocalGame,
    activeLevel,
    activeTimeControl,
  ]);

  const handlePromotionCheck = useCallback(
    (sourceSquare, targetSquare, piece) => {
      if (gameOver || turn !== playerColour) return false;
      if (!piece || piece[0] !== playerColour) return false;
      return chessRef.current
        .moves({ square: sourceSquare, verbose: true })
        .some((m) => m.to === targetSquare && Boolean(m.promotion));
    },
    [gameOver, turn, playerColour]
  );

  const handlePieceDrop = useCallback(
    (sourceSquare, targetSquare, piece) => {
      if (gameOver || turn !== playerColour) return false;
      if (!piece || piece[0] !== playerColour) return false;
      return applyMoveOnBoard({ from: sourceSquare, to: targetSquare });
    },
    [gameOver, turn, playerColour, applyMoveOnBoard]
  );

  const handlePromotionPieceSelect = useCallback(
    (piece, promoteFromSquare, promoteToSquare) => {
      if (gameOver || turn !== playerColour) return false;
      if (!piece || !promoteFromSquare || !promoteToSquare) return false;
      const promotion = piece[1]?.toLowerCase() || 'q';
      return applyMoveOnBoard({
        from: promoteFromSquare,
        to: promoteToSquare,
        promotion,
      });
    },
    [gameOver, turn, playerColour, applyMoveOnBoard]
  );

  const handleResign = useCallback(() => {
    if (gameOver || moves.length === 0) return;
    const result = playerColour === 'w' ? '0-1' : '1-0';
    finishLocalGame({ result, reason: 'RESIGN' }, playerColour, activeLevel, activeTimeControl);
  }, [gameOver, moves.length, playerColour, finishLocalGame, activeLevel, activeTimeControl]);

  const handleCopyPgn = useCallback(async () => {
    if (!finishedGamePayload?.pgn) return;
    try {
      await navigator.clipboard.writeText(finishedGamePayload.pgn);
      setCopiedPgn(true);
      setTimeout(() => setCopiedPgn(false), 2000);
    } catch {
      setCopiedPgn(false);
    }
  }, [finishedGamePayload]);

  const movePairs = useMemo(() => {
    const pairs = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        moveNumber: i / 2 + 1,
        white: moves[i],
        black: moves[i + 1] || '',
      });
    }
    return pairs;
  }, [moves]);

  const customSquareStyles = useMemo(() => {
    const styles = {};
    if (lastMove) {
      styles[lastMove.from] = { backgroundColor: 'rgba(245, 165, 36, 0.35)' };
      styles[lastMove.to] = { backgroundColor: 'rgba(245, 165, 36, 0.45)' };
    }
    const chess = chessRef.current;
    if (chess.inCheck()) {
      const board = chess.board();
      for (let r = 0; r < 8; r += 1) {
        for (let c = 0; c < 8; c += 1) {
          const sq = board[r][c];
          if (sq && sq.type === 'k' && sq.color === chess.turn()) {
            const file = 'abcdefgh'[c];
            const rank = String(8 - r);
            styles[`${file}${rank}`] = {
              backgroundColor: 'rgba(229, 72, 77, 0.55)',
            };
          }
        }
      }
    }
    return styles;
  }, [lastMove, fen]);

  const topColour = playerColour === 'w' ? 'b' : 'w';
  const bottomColour = playerColour;
  const aiColour = topColour;
  const showThinking = !gameOver && (isThinking || aiThinkingDelay) && turn === aiColour;

  return (
    <div className="min-h-screen bg-[#161512] text-[#EEEED2] px-4 py-6">
      <div className="mx-auto max-w-6xl grid grid-cols-1 lg:grid-cols-[minmax(320px,560px)_1fr] gap-6 items-start">
        {/* Left column: Top player bar + Board + Bottom player bar */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between rounded-lg bg-[#262421] px-4 py-2.5 border border-white/10">
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-3 w-3 rounded-full bg-[#F5A524]" />
              <div>
                <div className="text-sm font-semibold">
                  Stockfish Level {levelConfig.level} ({levelConfig.label})
                </div>
                <div className="text-xs text-neutral-400">~{levelConfig.elo} Elo · AI</div>
              </div>
              {showThinking && (
                <span className="ml-2 inline-flex items-center gap-1.5 rounded-full bg-[#F5A524]/15 px-2.5 py-0.5 text-xs font-medium text-[#F5A524]">
                  <span className="h-2 w-2 rounded-full bg-[#F5A524] animate-pulse" />
                  Thinking...
                </span>
              )}
            </div>
            <div
              className={`font-mono text-xl font-bold tabular-nums px-3 py-1 rounded ${
                clocks[topColour] < 10_000
                  ? 'bg-[#E5484D]/20 text-[#E5484D]'
                  : turn === topColour && !gameOver
                    ? 'bg-[#F5A524] text-[#161512]'
                    : 'bg-[#161512] text-neutral-200'
              }`}
            >
              {formatClock(clocks[topColour])}
            </div>
          </div>

          {/* Temporary react-chessboard instance; Member 3's shared Board replaces this in Phase 2 */}
          <div className="w-full max-w-[560px] aspect-square rounded-lg overflow-hidden shadow-xl border border-white/10">
            <Chessboard
              id="play-ai-board"
              position={fen}
              onPieceDrop={handlePieceDrop}
              onPromotionCheck={handlePromotionCheck}
              onPromotionPieceSelect={handlePromotionPieceSelect}
              boardOrientation={playerColour === 'b' ? 'black' : 'white'}
              arePiecesDraggable={!gameOver && turn === playerColour}
              animationDuration={150}
              customDarkSquareStyle={{ backgroundColor: '#769656' }}
              customLightSquareStyle={{ backgroundColor: '#EEEED2' }}
              customSquareStyles={customSquareStyles}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg bg-[#262421] px-4 py-2.5 border border-white/10">
            <div className="flex items-center gap-2.5">
              <span
                className={`inline-block h-3 w-3 rounded-full border border-white/40 ${
                  bottomColour === 'w' ? 'bg-white' : 'bg-neutral-900'
                }`}
              />
              <div>
                <div className="text-sm font-semibold">You</div>
                <div className="text-xs text-neutral-400">
                  Playing {bottomColour === 'w' ? 'White' : 'Black'} · {activeTimeControl} (Unrated)
                </div>
              </div>
            </div>
            <div
              className={`font-mono text-xl font-bold tabular-nums px-3 py-1 rounded ${
                clocks[bottomColour] < 10_000
                  ? 'bg-[#E5484D]/20 text-[#E5484D]'
                  : turn === bottomColour && !gameOver
                    ? 'bg-[#F5A524] text-[#161512]'
                    : 'bg-[#161512] text-neutral-200'
              }`}
            >
              {formatClock(clocks[bottomColour])}
            </div>
          </div>
        </div>

        {/* Right column: Setup controls, move list, result & PGN state */}
        <div className="flex flex-col gap-4">
          <div className="rounded-lg bg-[#262421] p-4 border border-white/10 space-y-4">
            <div className="flex items-center justify-between">
              <h1 className="text-lg font-bold">Play vs AI</h1>
              <span className="text-xs text-neutral-400">Local Stockfish WASM</span>
            </div>

            <div>
              <div className="flex items-center justify-between text-sm mb-1.5">
                <label htmlFor="ai-level-slider" className="text-neutral-300 font-medium">
                  AI Strength: Level {setupLevelConfig.level} — {setupLevelConfig.label}
                </label>
                <span className="text-xs text-[#F5A524] font-mono">~{setupLevelConfig.elo}</span>
              </div>
              <input
                id="ai-level-slider"
                type="range"
                min={1}
                max={AI_LEVELS.length}
                value={selectedLevel}
                onChange={(e) => setSelectedLevel(Number(e.target.value))}
                className="w-full accent-[#F5A524] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-neutral-500 mt-1">
                <span>1 (600)</span>
                <span>4 (1350)</span>
                <span>8 (2450)</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-xs text-neutral-400 mb-1.5">Play as</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { value: 'w', label: 'White' },
                    { value: 'random', label: 'Random' },
                    { value: 'b', label: 'Black' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setColourChoice(opt.value)}
                      className={`rounded px-2 py-1.5 text-xs font-medium transition ${
                        colourChoice === opt.value
                          ? 'bg-[#F5A524] text-[#161512]'
                          : 'bg-[#161512] text-neutral-300 hover:bg-white/10'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-xs text-neutral-400 mb-1.5">Time Control</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {AI_TIME_CONTROLS.map((tc) => (
                    <button
                      key={tc.value}
                      type="button"
                      onClick={() => setTimeControl(tc.value)}
                      className={`rounded px-2 py-1.5 text-xs font-medium transition ${
                        timeControl === tc.value
                          ? 'bg-[#F5A524] text-[#161512]'
                          : 'bg-[#161512] text-neutral-300 hover:bg-white/10'
                      }`}
                    >
                      {tc.value}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={startNewGame}
                className="flex-1 rounded bg-[#F5A524] px-4 py-2 text-sm font-semibold text-[#161512] hover:brightness-110 transition"
              >
                New Game
              </button>
              <button
                type="button"
                onClick={handleResign}
                disabled={Boolean(gameOver) || moves.length === 0}
                className="rounded bg-[#E5484D]/20 border border-[#E5484D]/40 px-4 py-2 text-sm font-semibold text-[#E5484D] disabled:opacity-40 disabled:cursor-not-allowed hover:bg-[#E5484D]/30 transition"
              >
                Resign
              </button>
            </div>

            {engineError && (
              <div className="rounded bg-[#E5484D]/15 border border-[#E5484D]/40 px-3 py-2 text-xs text-[#E5484D]">
                {engineError}
              </div>
            )}
          </div>

          {gameOver && finishedGamePayload && (
            <div className="rounded-lg bg-[#262421] p-4 border border-[#F5A524]/40 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wider text-[#F5A524]">Game Over</div>
                  <div className="text-lg font-bold">
                    {gameOver.result} · {gameOver.reason}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyPgn}
                  className="rounded bg-[#161512] px-3 py-1.5 text-xs font-medium text-neutral-200 border border-white/10 hover:bg-white/10"
                >
                  {copiedPgn ? 'Copied PGN' : 'Copy PGN'}
                </button>
              </div>
              <pre className="max-h-32 overflow-y-auto rounded bg-[#161512] p-2.5 text-xs font-mono text-neutral-300 whitespace-pre-wrap break-words">
                {finishedGamePayload.pgn}
              </pre>
            </div>
          )}

          <div className="rounded-lg bg-[#262421] p-4 border border-white/10">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-neutral-200">Moves</h2>
              <span className="text-xs text-neutral-400">{moves.length} plies</span>
            </div>
            {movePairs.length === 0 ? (
              <p className="text-xs text-neutral-500">
                Make a move on the board to begin playing.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto grid grid-cols-[2.5rem_1fr_1fr] gap-y-1 text-sm font-mono">
                {movePairs.map((pair) => (
                  <div key={pair.moveNumber} className="contents">
                    <span className="text-neutral-500">{pair.moveNumber}.</span>
                    <span className="text-neutral-100">{pair.white}</span>
                    <span className="text-neutral-300">{pair.black}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
