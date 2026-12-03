import { useCallback, useEffect, useRef, useState } from 'react';

function createAbortError() {
  const err = new Error('Engine analysis cancelled');
  err.name = 'AbortError';
  err.cancelled = true;
  return err;
}

export function useEngine() {
  const workerRef = useRef(null);
  const pendingRef = useRef(new Map());
  const nextIdRef = useRef(1);
  const [isThinking, setIsThinking] = useState(false);

  const rejectAllPending = useCallback(() => {
    for (const { reject } of pendingRef.current.values()) {
      reject(createAbortError());
    }
    pendingRef.current.clear();
    setIsThinking(false);
  }, []);

  const ensureWorker = useCallback(() => {
    if (workerRef.current) return workerRef.current;

    const worker = new Worker(new URL('../workers/stockfish.worker.js', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event) => {
      const data = event.data;
      if (!data || data.id === undefined) return;
      const entry = pendingRef.current.get(data.id);
      if (!entry) return;

      pendingRef.current.delete(data.id);
      setIsThinking(pendingRef.current.size > 0);

      if (data.cancelled) {
        entry.reject(createAbortError());
      } else if (data.error) {
        entry.reject(new Error(data.error));
      } else {
        entry.resolve({
          bestmove: data.bestmove ?? null,
          cp: data.cp ?? null,
          mate: data.mate ?? null,
          pv: Array.isArray(data.pv) ? data.pv : [],
          depth: data.depth ?? 0,
        });
      }
    };

    worker.onerror = (err) => {
      const error = new Error(err?.message || 'Stockfish worker failed');
      for (const { reject } of pendingRef.current.values()) {
        reject(error);
      }
      pendingRef.current.clear();
      setIsThinking(false);
    };

    workerRef.current = worker;
    return worker;
  }, []);

  useEffect(() => {
    ensureWorker();
    return () => {
      rejectAllPending();
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, [ensureWorker, rejectAllPending]);

  const analyse = useCallback(
    (fen, opts = {}) => {
      if (!fen) return Promise.reject(new Error('FEN is required'));
      const worker = ensureWorker();
      const id = nextIdRef.current;
      nextIdRef.current += 1;

      return new Promise((resolve, reject) => {
        pendingRef.current.set(id, { resolve, reject });
        setIsThinking(true);
        worker.postMessage({
          id,
          fen,
          depth: opts.depth,
          movetime: opts.movetime,
          skill: opts.skill,
          multipv: opts.multipv,
        });
      });
    },
    [ensureWorker]
  );

  const cancel = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.postMessage({ type: 'stop' });
    }
    rejectAllPending();
  }, [rejectAllPending]);

  return { analyse, cancel, isThinking };
}
