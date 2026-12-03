import { Chess } from 'chess.js';
import { classifyMove } from './classify.js';
import { computeGameAccuracy } from './accuracy.js';

function createAbortError() {
  const err = new Error('Game analysis cancelled');
  err.name = 'AbortError';
  err.cancelled = true;
  return err;
}

function assertNotAborted(signal, cancel) {
  if (signal?.aborted) {
    cancel?.();
    throw createAbortError();
  }
}

function buildReplaySteps(pgn) {
  const parsed = new Chess();
  parsed.loadPgn(pgn);
  const history = parsed.history({ verbose: true });
  if (history.length === 0) {
    throw new Error('PGN contains no moves');
  }

  const startFen = parsed.getHeaders().FEN;
  const replay = startFen ? new Chess(startFen) : new Chess();
  const steps = [];

  for (const h of history) {
    const fenBefore = replay.fen();
    const move = replay.move({ from: h.from, to: h.to, promotion: h.promotion });
    steps.push({
      fenBefore,
      fenAfter: replay.fen(),
      played: move.lan,
      san: move.san,
      turn: move.color,
      isCheckmateAfter: replay.isCheckmate(),
      isDrawAfter: replay.isDraw(),
    });
  }

  return steps;
}

function toEvalPair(res) {
  if (!res) return { cp: 0, mate: null };
  if (res.mate !== null && res.mate !== undefined) {
    return { cp: null, mate: res.mate };
  }
  return { cp: res.cp ?? 0, mate: null };
}

/**
 * Walk every ply of a PGN, evaluate positions at depth 12-14 via the Stockfish worker,
 * classify each move, compute Lichess-style accuracy, and report progress (ply i / n).
 */
export async function analyseGame({
  pgn,
  analyse,
  cancel,
  depth = 12,
  onProgress,
  signal,
}) {
  if (typeof analyse !== 'function') {
    throw new Error('analyse callback is required');
  }
  assertNotAborted(signal, cancel);

  const steps = buildReplaySteps(pgn);
  const total = steps.length;
  const onAbort = () => cancel?.();
  signal?.addEventListener?.('abort', onAbort, { once: true });

  try {
    onProgress?.({ current: 0, total, ply: 0 });

    let currentRes = await analyse(steps[0].fenBefore, { depth });
    assertNotAborted(signal, cancel);

    const plies = [];

    for (let i = 0; i < total; i += 1) {
      const step = steps[i];
      const evalBefore = toEvalPair(currentRes);
      const best = currentRes?.bestmove || step.played;
      const pv = Array.isArray(currentRes?.pv) ? currentRes.pv : [];

      let nextRes;
      if (step.isCheckmateAfter) {
        nextRes = { bestmove: null, cp: null, mate: step.turn === 'w' ? 1 : -1, pv: [] };
      } else if (step.isDrawAfter) {
        nextRes = { bestmove: null, cp: 0, mate: null, pv: [] };
      } else {
        nextRes = await analyse(step.fenAfter, { depth });
        assertNotAborted(signal, cancel);
      }

      const evalAfter = toEvalPair(nextRes);
      const classification = classifyMove({
        evalBefore,
        evalAfter,
        turn: step.turn,
        played: step.played,
        best,
      });

      plies.push({
        fen: step.fenBefore,
        san: step.san,
        played: step.played,
        best,
        pv,
        evalBefore,
        evalAfter,
        classification,
      });

      currentRes = nextRes;
      onProgress?.({ current: i + 1, total, ply: i + 1 });
    }

    const accuracy = computeGameAccuracy(plies);
    return { depth, plies, accuracy };
  } finally {
    signal?.removeEventListener?.('abort', onAbort);
  }
}
