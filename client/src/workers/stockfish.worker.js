import { parseBestMove, parseUciInfo, sideToMoveFromFen } from './uciParser.js';

const STOCKFISH_URL =
  '/stockfish/stockfish-nnue-16-single.js#/stockfish/stockfish-nnue-16-single.wasm';

const sf = new Worker(STOCKFISH_URL);

const queue = [];
let engineReady = false;
let active = null;
let currentSkill = null;
let currentMultiPv = null;

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function postCancelled(id) {
  self.postMessage({
    id,
    bestmove: null,
    cp: null,
    mate: null,
    pv: [],
    depth: 0,
    cancelled: true,
  });
}

function sendGoCommand(job) {
  sf.postMessage(`position fen ${job.fen}`);
  const parts = ['go'];
  if (Number.isFinite(job.depth) && job.depth > 0) {
    parts.push('depth', String(Math.round(job.depth)));
  }
  if (Number.isFinite(job.movetime) && job.movetime > 0) {
    parts.push('movetime', String(Math.round(job.movetime)));
  }
  if (parts.length === 1) {
    parts.push('depth', '12');
  }
  sf.postMessage(parts.join(' '));
}

function processNext() {
  if (!engineReady || active || queue.length === 0) return;

  const job = queue.shift();
  const skill = Number.isFinite(job.skill) ? clamp(job.skill, 0, 20) : 20;
  const multipv = Number.isFinite(job.multipv) ? clamp(job.multipv, 1, 5) : 1;

  active = {
    job,
    sideToMove: sideToMoveFromFen(job.fen),
    depth: 0,
    cp: 0,
    mate: null,
    pv: [],
    lines: new Map(),
    stopped: false,
    awaitingReady: false,
  };

  let sentOption = false;
  if (skill !== currentSkill) {
    sf.postMessage(`setoption name Skill Level value ${skill}`);
    currentSkill = skill;
    sentOption = true;
  }
  if (multipv !== currentMultiPv) {
    sf.postMessage(`setoption name MultiPV value ${multipv}`);
    currentMultiPv = multipv;
    sentOption = true;
  }

  if (sentOption) {
    active.awaitingReady = true;
    sf.postMessage('isready');
  } else {
    sendGoCommand(job);
  }
}

function finishActive(bestmove) {
  if (!active) return;
  const finished = active;
  active = null;

  if (finished.stopped) {
    postCancelled(finished.job.id);
  } else {
    const primary = finished.lines.get(1);
    const cp = primary ? primary.cp : finished.cp;
    const mate = primary ? primary.mate : finished.mate;
    const pv = primary ? primary.pv : finished.pv;
    const depth = primary ? primary.depth : finished.depth;

    self.postMessage({
      id: finished.job.id,
      bestmove,
      cp,
      mate,
      pv,
      depth,
    });
  }

  processNext();
}

sf.onmessage = (event) => {
  const line = typeof event.data === 'string' ? event.data.trim() : '';
  if (!line) return;

  if (line === 'uciok') {
    sf.postMessage('isready');
    return;
  }

  if (line === 'readyok') {
    if (!engineReady) {
      engineReady = true;
      processNext();
      return;
    }
    if (active && active.awaitingReady) {
      active.awaitingReady = false;
      if (active.stopped) {
        const id = active.job.id;
        active = null;
        postCancelled(id);
        processNext();
      } else {
        sendGoCommand(active.job);
      }
    }
    return;
  }

  if (line.startsWith('info ') && active && !active.awaitingReady && !active.stopped) {
    const info = parseUciInfo(line, active.sideToMove);
    if (!info) return;
    active.lines.set(info.multipv, info);
    if (info.multipv === 1) {
      active.depth = info.depth;
      active.cp = info.cp;
      active.mate = info.mate;
      active.pv = info.pv;
    }
    return;
  }

  if (line.startsWith('bestmove ')) {
    finishActive(parseBestMove(line));
  }
};

sf.onerror = (err) => {
  if (active) {
    const id = active.job.id;
    active = null;
    self.postMessage({ id, error: err?.message || 'Stockfish worker error' });
  }
  while (queue.length > 0) {
    const q = queue.shift();
    self.postMessage({ id: q.id, error: err?.message || 'Stockfish worker error' });
  }
};

self.onmessage = (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'stop') {
    if (msg.id !== undefined) {
      for (let i = queue.length - 1; i >= 0; i -= 1) {
        if (queue[i].id === msg.id) {
          queue.splice(i, 1);
          postCancelled(msg.id);
        }
      }
      if (active && active.job.id === msg.id && !active.stopped) {
        active.stopped = true;
        if (!active.awaitingReady) sf.postMessage('stop');
      }
      return;
    }

    while (queue.length > 0) {
      const q = queue.shift();
      postCancelled(q.id);
    }
    if (active && !active.stopped) {
      active.stopped = true;
      if (!active.awaitingReady) sf.postMessage('stop');
    }
    return;
  }

  if (!msg.fen || msg.id === undefined) return;
  queue.push({
    id: msg.id,
    fen: msg.fen,
    depth: msg.depth,
    movetime: msg.movetime,
    skill: msg.skill,
    multipv: msg.multipv,
  });
  processNext();
};

sf.postMessage('uci');
