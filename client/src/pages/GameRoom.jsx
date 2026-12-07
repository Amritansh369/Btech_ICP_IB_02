import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Chess } from 'chess.js';
import Board from '../components/board/Board.jsx';
import MoveList from '../components/movelist/MoveList.jsx';
import Clock from '../components/clock/Clock.jsx';
import { useSocket } from '../hooks/useSocket.js';
import { useAuth } from '../store/auth.js';
import { emitAck } from '../socket.js';
import api from '../api.js';
import { sounds, soundForSan } from '../utils/sound.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LIVE = new Set(['WAITING', 'ACTIVE']);
const other = (c) => (c === 'w' ? 'b' : 'w');

const REASON_TEXT = {
  CHECKMATE: 'by checkmate',
  RESIGN: 'by resignation',
  TIMEOUT: 'on time',
  STALEMATE: 'by stalemate',
  THREEFOLD: 'by threefold repetition',
  FIFTY_MOVE: 'by the 50-move rule',
  INSUFFICIENT: 'by insufficient material',
  AGREEMENT: 'by agreement',
  ABORT: 'game aborted',
};

const ERROR_TEXT = {
  ILLEGAL_MOVE: 'Illegal move',
  NOT_YOUR_TURN: 'Not your turn',
  GAME_OVER: 'The game is over',
  STALE_MOVE: 'Out of sync — refreshed the position',
  NOT_A_PLAYER: 'You are spectating this game',
  GAME_NOT_FOUND: 'Game not found',
  GAME_NOT_STARTED: 'The game has not started yet',
  CANNOT_ABORT: 'Too late to abort — resign instead',
  NO_DRAW_OFFER: 'There is no draw offer',
  RATE_LIMITED: 'Slow down — too many messages',
  BAD_REQUEST: 'Invalid request',
  TIMEOUT: 'Server did not answer',
  NOT_CONNECTED: 'Not connected',
};

function resultText(result, reason, you) {
  if (reason === 'ABORT') return { title: 'Game aborted', tone: 'neutral' };
  if (result === '1/2-1/2') return { title: 'Draw', tone: 'neutral' };
  const winner = result === '1-0' ? 'w' : 'b';
  if (you === 'spectator')
    return { title: `${winner === 'w' ? 'White' : 'Black'} won`, tone: 'neutral' };
  return winner === you ? { title: 'You won!', tone: 'win' } : { title: 'You lost', tone: 'loss' };
}

function kingSquare(chess, colour) {
  const board = chess.board();
  for (const row of board)
    for (const sq of row) if (sq?.type === 'k' && sq.color === colour) return sq.square;
  return null;
}

function PlayerBar({ player, colour, ms, running, connected, delta, isYou }) {
  return (
    <div className="flex w-full max-w-[560px] items-center gap-3 rounded-lg border border-white/10 bg-[#1f1d1a] px-3 py-2">
      <span
        className={`h-3 w-3 shrink-0 rounded-full border border-black/40 ${colour === 'w' ? 'bg-white' : 'bg-neutral-900'}`}
      />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate text-sm font-medium text-white">
          {player?.name ?? (colour === 'w' ? 'White' : 'Black')}
          {isYou && <span className="text-xs text-neutral-500">(you)</span>}
          {player?.rating != null && (
            <span className="font-mono text-xs text-neutral-400">{player.rating}</span>
          )}
          {delta != null && delta !== 0 && (
            <span
              className={`font-mono text-xs ${delta > 0 ? 'text-emerald-400' : 'text-red-400'}`}
            >
              {delta > 0 ? `+${delta}` : delta}
            </span>
          )}
        </p>
        {connected === false && <p className="text-xs text-red-400">disconnected</p>}
      </div>
      <Clock ms={ms} running={running} />
    </div>
  );
}

export default function GameRoom() {
  const { id: gameId } = useParams();
  const navigate = useNavigate();
  const me = useAuth((s) => s.user);
  const { socket, connected } = useSocket();

  const [game, setGame] = useState(null); // last game:state (static info)
  const [moves, setMoves] = useState([]); // confirmed [{san, uci, fen}]
  const [pending, setPending] = useState(null); // optimistic { fen, san, uci }
  const [clocks, setClocks] = useState({ w: 0, b: 0, at: Date.now() });
  const [turn, setTurn] = useState('w');
  const [status, setStatus] = useState('WAITING');
  const [over, setOver] = useState(null);
  const [showOver, setShowOver] = useState(false);
  const [drawOfferBy, setDrawOfferBy] = useState(null);
  const [presence, setPresence] = useState({ w: {}, b: {} });
  const [spectators, setSpectators] = useState(0);
  const [chat, setChat] = useState([]);
  const [chatText, setChatText] = useState('');
  const [tab, setTab] = useState('moves');
  const [viewPly, setViewPly] = useState(null); // null = follow live
  const [toast, setToast] = useState('');
  const [loadError, setLoadError] = useState('');
  const [, setNow] = useState(0);
  const lowTimePlayed = useRef(false);
  const chatEnd = useRef(null);
  const movesRef = useRef(moves);
  movesRef.current = moves;

  const you = game?.you ?? 'spectator';
  const isPlayer = you === 'w' || you === 'b';
  const live = LIVE.has(status);

  const flash = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast((t) => (t === msg ? '' : t)), 2500);
  }, []);

  const join = useCallback(async () => {
    const res = await emitAck('game:join', { gameId });
    if (!res.ok) setLoadError(ERROR_TEXT[res.code] || res.code);
  }, [gameId]);

  // ---- socket wiring -----------------------------------------------------
  useEffect(() => {
    if (!socket) return undefined;
    const mine = (p) => p?.gameId === gameId;

    const onState = (s) => {
      if (!mine(s)) return;
      setLoadError('');
      setGame(s);
      setMoves(s.moves.map(({ san, uci, fen }) => ({ san, uci, fen })));
      setPending(null);
      setClocks({ ...s.clocks, at: Date.now() });
      setTurn(s.turn);
      setStatus(s.status);
      setDrawOfferBy(s.drawOfferBy);
      setPresence(s.presence ?? { w: {}, b: {} });
      setSpectators(s.spectators ?? 0);
      setChat(s.chat ?? []);
      if (!LIVE.has(s.status))
        setOver({ result: s.result, reason: s.reason, ratingDelta: s.ratingDelta });
    };
    const onMoved = (m) => {
      if (!mine(m)) return;
      setMoves((prev) => [...prev.slice(0, m.moveNo - 1), { san: m.san, uci: m.uci, fen: m.fen }]);
      setPending(null);
      setClocks({ ...m.clocks, at: Date.now() });
      setTurn(m.turn);
      setStatus('ACTIVE');
      setDrawOfferBy(null);
      soundForSan(m.san);
    };
    const onOver = (o) => {
      if (!mine(o)) return;
      setOver(o);
      setShowOver(true);
      setStatus(o.reason === 'ABORT' ? 'ABORTED' : 'FINISHED');
      setDrawOfferBy(null);
      setPending(null);
      sounds.end();
      useAuth.getState().fetchMe();
    };
    const onError = (e) => {
      if (e?.gameId && e.gameId !== gameId) return;
      flash(ERROR_TEXT[e.code] || e.code);
      if (e.code === 'STALE_MOVE' || e.code === 'ILLEGAL_MOVE' || e.code === 'NOT_YOUR_TURN')
        join();
    };
    const onStatus = (p) => {
      if (!mine(p)) return;
      setPresence((prev) => ({ ...prev, [p.colour]: { connected: p.connected, since: p.since } }));
    };
    const onDrawOffered = (p) => {
      if (!mine(p)) return;
      setDrawOfferBy(p.by);
      sounds.notify();
    };
    const onDrawDeclined = (p) => {
      if (!mine(p)) return;
      setDrawOfferBy(null);
      flash('Draw offer declined');
    };
    const onSpectators = (p) => mine(p) && setSpectators(p.count);
    const onChat = (m) => mine(m) && setChat((c) => [...c, m]);
    const onConnect = () => join(); // reconnect → full state restore

    socket.on('game:state', onState);
    socket.on('game:moved', onMoved);
    socket.on('game:over', onOver);
    socket.on('game:error', onError);
    socket.on('opponent:status', onStatus);
    socket.on('game:draw-offered', onDrawOffered);
    socket.on('game:draw-declined', onDrawDeclined);
    socket.on('game:spectators', onSpectators);
    socket.on('chat:message', onChat);
    socket.on('connect', onConnect);
    if (socket.connected) join();

    return () => {
      socket.off('game:state', onState);
      socket.off('game:moved', onMoved);
      socket.off('game:over', onOver);
      socket.off('game:error', onError);
      socket.off('opponent:status', onStatus);
      socket.off('game:draw-offered', onDrawOffered);
      socket.off('game:draw-declined', onDrawDeclined);
      socket.off('game:spectators', onSpectators);
      socket.off('chat:message', onChat);
      socket.off('connect', onConnect);
      socket.emit('game:leave', { gameId });
    };
  }, [socket, gameId, join, flash]);

  // ---- clock ticking (display only) -------------------------------------
  useEffect(() => {
    if (status !== 'ACTIVE') return undefined;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [status]);

  // Server clocks interpolated locally since they arrived; recomputed on every tick.
  const shown = { w: clocks.w, b: clocks.b };
  if (status === 'ACTIVE' && moves.length > 0) {
    shown[turn] = Math.max(0, shown[turn] - (Date.now() - clocks.at));
  }

  useEffect(() => {
    if (!isPlayer || status !== 'ACTIVE') return;
    if (shown[you] < 10_000 && !lowTimePlayed.current) {
      lowTimePlayed.current = true;
      sounds.lowTime();
    }
  });

  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: 'nearest' });
  }, [chat, tab]);

  // ---- board -------------------------------------------------------------
  const liveFen = pending?.fen ?? moves[moves.length - 1]?.fen ?? game?.fen ?? START_FEN;
  const viewing = viewPly != null && viewPly < moves.length;
  const boardFen = viewing ? (viewPly === 0 ? START_FEN : moves[viewPly - 1].fen) : liveFen;
  const lastUci = viewing
    ? moves[viewPly - 1]?.uci
    : (pending?.uci ?? moves[moves.length - 1]?.uci);
  const lastMove = lastUci ? { from: lastUci.slice(0, 2), to: lastUci.slice(2, 4) } : null;
  const checkSquare = useMemo(() => {
    try {
      const c = new Chess(boardFen);
      return c.inCheck() ? kingSquare(c, c.turn()) : null;
    } catch {
      return null;
    }
  }, [boardFen]);

  const canMove = isPlayer && live && !pending && !viewing && turn === you && connected;

  // Validates locally, shows the move optimistically, then lets the server decide.
  // Returns synchronously whether the board should accept the drop.
  const sendMove = useCallback(
    ({ from, to, promotion }) => {
      if (!canMove) return false;
      const chess = new Chess(liveFen);
      let mv;
      try {
        mv = chess.move({ from, to, promotion });
      } catch {
        return false;
      }
      setPending({ fen: chess.fen(), san: mv.san, uci: mv.lan });
      soundForSan(mv.san);
      emitAck('game:move', {
        gameId,
        uci: mv.lan.slice(0, 4),
        ...(mv.promotion ? { promotion: mv.promotion } : {}),
        moveNo: movesRef.current.length + 1,
      }).then((res) => {
        if (!res.ok) setPending(null); // roll back; game:error triggers a resync
      });
      return true;
    },
    [canMove, liveFen, gameId]
  );

  const onPieceDrop = useCallback((from, to) => sendMove({ from, to }), [sendMove]);

  const onPromotionCheck = useCallback(
    (from, to, piece) => {
      if (!canMove || piece?.[1] !== 'P') return false;
      return new Chess(liveFen)
        .moves({ square: from, verbose: true })
        .some((m) => m.to === to && m.promotion);
    },
    [canMove, liveFen]
  );

  const onPromotionPieceSelect = useCallback(
    (piece, from, to) => {
      if (!piece || !from || !to) return false;
      return sendMove({ from, to, promotion: piece[1].toLowerCase() });
    },
    [sendMove]
  );

  // ---- actions -----------------------------------------------------------
  const act = async (event) => {
    const res = await emitAck(event, { gameId });
    if (!res.ok) flash(ERROR_TEXT[res.code] || res.code);
    return res;
  };

  const resign = () => {
    if (window.confirm('Resign this game?')) act('game:resign');
  };

  async function sendChat(e) {
    e.preventDefault();
    const text = chatText.trim();
    if (!text) return;
    const res = await emitAck('chat:message', { gameId, text });
    if (res.ok) setChatText('');
    else flash(ERROR_TEXT[res.code] || res.code);
  }

  async function report() {
    const opp = game?.[you === 'w' ? 'black' : 'white'];
    if (!opp?.id) return;
    const reason = window.prompt(`Report ${opp.name ?? 'opponent'} — what happened?`);
    if (!reason || reason.trim().length < 3) return;
    try {
      await api.post('/reports', { gameId, reportedId: opp.id, reason: reason.trim() });
      flash('Report sent to the admins');
    } catch (err) {
      flash(err.message);
    }
  }

  // ---- render ------------------------------------------------------------
  if (loadError && !game) {
    return (
      <main className="flex flex-col items-center gap-3 px-4 py-16 text-center">
        <p className="text-neutral-300">{loadError}</p>
        <Link to="/" className="text-[#F5A524] hover:underline">
          Back to lobby
        </Link>
      </main>
    );
  }
  if (!game) {
    return <main className="px-4 py-16 text-center text-neutral-400">Loading game…</main>;
  }

  const bottom = you === 'b' ? 'b' : 'w';
  const top = other(bottom);
  const players = { w: game.white, b: game.black };
  const opp = isPlayer ? other(you) : null;
  const oppAway = isPlayer && live && presence[opp]?.connected === false;
  const delta = over?.ratingDelta;
  const res = over ? resultText(over.result, over.reason, you) : null;
  const moveListData = (pending ? [...moves, { san: pending.san }] : moves).map((m) => ({
    san: m.san,
  }));

  const bar = (c) => (
    <PlayerBar
      player={players[c]}
      colour={c}
      ms={shown[c]}
      running={status === 'ACTIVE' && moves.length > 0 && turn === c}
      connected={presence[c]?.connected === false && live ? false : undefined}
      delta={over && !live ? delta?.[c] : null}
      isYou={c === you}
    />
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-4">
      {!connected && (
        <div className="mb-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Connection lost — reconnecting… your clock keeps running on the server.
        </div>
      )}
      {oppAway && (
        <div className="mb-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          Opponent disconnected
          {presence[opp]?.since
            ? ` ${Math.floor((Date.now() - presence[opp].since) / 1000)}s ago`
            : ''}{' '}
          — their clock is still running.
        </div>
      )}
      {you === 'spectator' && (
        <div className="mb-3 rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-sm text-sky-200">
          You are spectating this game.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,560px)_1fr]">
        <section className="flex flex-col items-center gap-2">
          {bar(top)}
          <Board
            id={`game-${gameId}`}
            position={boardFen}
            orientation={bottom === 'b' ? 'black' : 'white'}
            readOnly={!canMove}
            lastMove={lastMove}
            checkSquare={checkSquare}
            onPieceDrop={onPieceDrop}
            onPromotionCheck={onPromotionCheck}
            onPromotionPieceSelect={onPromotionPieceSelect}
          />
          {bar(bottom)}
        </section>

        <section className="flex flex-col gap-3">
          <div className="rounded-xl border border-white/10 bg-[#1f1d1a] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-neutral-300">
                {game.timeControl} · {game.category} · {game.rated ? 'rated' : 'casual'}
              </span>
              <span className="text-neutral-500">👁 {spectators}</span>
            </div>
            <p className="mb-3 text-sm text-neutral-400" aria-live="polite">
              {!live && res
                ? `${res.title} — ${REASON_TEXT[over.reason] ?? ''}`
                : status === 'WAITING'
                  ? 'Waiting for White’s first move (20 s to start or the game is aborted)'
                  : `${turn === 'w' ? 'White' : 'Black'} to move${turn === you ? ' — your turn' : ''}`}
            </p>

            {isPlayer && live && (
              <div className="flex flex-wrap gap-2">
                {moves.length < 2 ? (
                  <button type="button" onClick={() => act('game:abort')} className="btn-secondary">
                    Abort
                  </button>
                ) : (
                  <button type="button" onClick={resign} className="btn-secondary">
                    Resign
                  </button>
                )}
                {status === 'ACTIVE' && drawOfferBy !== you && drawOfferBy !== opp && (
                  <button
                    type="button"
                    onClick={() => act('game:draw-offer')}
                    className="btn-secondary"
                  >
                    Offer draw
                  </button>
                )}
                {drawOfferBy === you && (
                  <span className="self-center text-sm text-neutral-400">Draw offered…</span>
                )}
              </div>
            )}
            {isPlayer && live && drawOfferBy === opp && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-[#F5A524]/40 bg-[#F5A524]/10 p-2 text-sm">
                <span className="text-white">Opponent offers a draw</span>
                <button
                  type="button"
                  onClick={() => act('game:draw-accept')}
                  className="btn-primary"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => act('game:draw-decline')}
                  className="btn-secondary"
                >
                  Decline
                </button>
              </div>
            )}
            {!live && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => navigate('/')} className="btn-primary">
                  New game
                </button>
                {moves.length > 0 && (
                  <Link to={`/review/${gameId}`} className="btn-secondary">
                    Review
                  </Link>
                )}
                {isPlayer && (
                  <button type="button" onClick={report} className="btn-secondary">
                    Report
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex min-h-[320px] flex-col rounded-xl border border-white/10 bg-[#1f1d1a]">
            <div className="flex border-b border-white/10 text-sm" role="tablist">
              {['moves', ...(isPlayer ? ['chat'] : [])].map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={`flex-1 px-4 py-2 capitalize ${tab === t ? 'border-b-2 border-[#F5A524] text-white' : 'text-neutral-400 hover:text-white'}`}
                >
                  {t}
                  {t === 'chat' && chat.length > 0 ? ` (${chat.length})` : ''}
                </button>
              ))}
            </div>
            {tab === 'moves' ? (
              <div className="flex-1 p-3">
                <MoveList
                  moves={moveListData}
                  activePly={viewing ? viewPly : moveListData.length}
                  onSelectPly={(p) => setViewPly(p >= moves.length ? null : p)}
                />
                {viewing && (
                  <button
                    type="button"
                    onClick={() => setViewPly(null)}
                    className="mt-3 text-sm text-[#F5A524] hover:underline"
                  >
                    Back to live position →
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col">
                <ul className="max-h-72 flex-1 space-y-1 overflow-y-auto p-3 text-sm">
                  {chat.length === 0 && <li className="text-neutral-500">No messages yet.</li>}
                  {chat.map((m, i) => {
                    const c = m.colour ?? (m.userId === players.w?.id ? 'w' : 'b');
                    return (
                      <li key={`${m.ts}-${i}`} className="break-words">
                        <span className="font-medium text-neutral-400">
                          {players[c]?.name ?? (c === 'w' ? 'White' : 'Black')}:
                        </span>{' '}
                        <span className="text-neutral-100">{m.text}</span>
                      </li>
                    );
                  })}
                  <li ref={chatEnd} />
                </ul>
                <form onSubmit={sendChat} className="flex gap-2 border-t border-white/10 p-2">
                  <input
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    maxLength={200}
                    placeholder="Say something…"
                    aria-label="Chat message"
                    className="min-w-0 flex-1 rounded border border-white/10 bg-[#262421] px-2 py-1 text-sm outline-none focus:border-[#F5A524]"
                  />
                  <button type="submit" className="btn-primary">
                    Send
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>
      </div>

      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md bg-neutral-800 px-4 py-2 text-sm text-white shadow-lg"
        >
          {toast}
        </div>
      )}

      {showOver && res && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#1f1d1a] p-6 text-center shadow-2xl">
            <p
              className={`text-2xl font-bold ${res.tone === 'win' ? 'text-emerald-400' : res.tone === 'loss' ? 'text-red-400' : 'text-white'}`}
            >
              {res.title}
            </p>
            <p className="mt-1 text-sm text-neutral-400">
              {over.result ?? ''} {REASON_TEXT[over.reason] ?? ''}
            </p>
            {isPlayer && game.rated && over.reason !== 'ABORT' && (
              <p className="mt-3 font-mono text-lg">
                Rating{' '}
                <span className={delta?.[you] >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                  {delta?.[you] >= 0 ? `+${delta?.[you] ?? 0}` : delta?.[you]}
                </span>
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => navigate('/')} className="btn-primary">
                New game
              </button>
              {moves.length > 0 && (
                <Link to={`/review/${gameId}`} className="btn-secondary">
                  Review
                </Link>
              )}
              <button type="button" onClick={() => setShowOver(false)} className="btn-secondary">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
