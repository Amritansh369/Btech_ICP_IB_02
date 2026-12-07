import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../store/auth.js';
import { useSocket } from '../hooks/useSocket.js';
import { emitAck } from '../socket.js';
import { sounds } from '../utils/sound.js';

const TIME_CONTROLS = [
  { tc: '1+0', label: 'Bullet', category: 'bullet' },
  { tc: '3+2', label: 'Blitz', category: 'blitz' },
  { tc: '5+0', label: 'Blitz', category: 'blitz' },
  { tc: '10+0', label: 'Rapid', category: 'rapid' },
];

// Mirrors the server: ±100, +50 every 10 s, max ±400 (SPEC: Matchmaking).
const bandAt = (sec) => Math.min(400, 100 + 50 * Math.floor(sec / 10));

export default function Lobby() {
  const user = useAuth((s) => s.user);
  const { socket, connected } = useSocket();
  const navigate = useNavigate();
  const [rated, setRated] = useState(true);
  const [searching, setSearching] = useState(null); // { tc, since }
  const [elapsed, setElapsed] = useState(0);
  const [timedOut, setTimedOut] = useState(null);
  const [error, setError] = useState('');
  const searchingRef = useRef(null);
  searchingRef.current = searching;

  useEffect(() => {
    if (!socket) return undefined;
    const onFound = ({ gameId }) => {
      sounds.notify();
      setSearching(null);
      navigate(`/game/${gameId}`);
    };
    const onTimeout = ({ timeControl }) => {
      setSearching(null);
      setTimedOut(timeControl);
    };
    const onError = ({ message }) => {
      setSearching(null);
      setError(message || 'Matchmaking failed');
    };
    socket.on('match:found', onFound);
    socket.on('queue:timeout', onTimeout);
    socket.on('queue:error', onError);
    return () => {
      socket.off('match:found', onFound);
      socket.off('queue:timeout', onTimeout);
      socket.off('queue:error', onError);
      if (searchingRef.current) socket.emit('queue:leave', {});
    };
  }, [socket, navigate]);

  useEffect(() => {
    if (!searching) return undefined;
    const id = setInterval(
      () => setElapsed(Math.floor((Date.now() - searching.since) / 1000)),
      250
    );
    return () => clearInterval(id);
  }, [searching]);

  async function join(tc) {
    setError('');
    setTimedOut(null);
    if (searching) await emitAck('queue:leave', {});
    setElapsed(0);
    setSearching({ tc, since: Date.now() });
    const res = await emitAck('queue:join', { timeControl: tc, rated });
    if (!res.ok) {
      setSearching(null);
      setError(
        res.code === 'ACCOUNT_BANNED'
          ? 'Your account is banned.'
          : `Could not join queue (${res.code})`
      );
    }
  }

  async function cancel() {
    await emitAck('queue:leave', {});
    setSearching(null);
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[1fr_320px]">
      <section className="rounded-xl border border-white/10 bg-[#1f1d1a] p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold text-white">Play online</h1>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-neutral-300">
            <input
              type="checkbox"
              checked={rated}
              disabled={Boolean(searching)}
              onChange={(e) => setRated(e.target.checked)}
              className="accent-[#F5A524]"
            />
            Rated
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TIME_CONTROLS.map(({ tc, label, category }) => {
            const active = searching?.tc === tc;
            return (
              <button
                key={tc}
                type="button"
                disabled={!connected}
                onClick={() => (active ? cancel() : join(tc))}
                className={`flex aspect-[4/3] flex-col items-center justify-center rounded-lg border text-center transition disabled:opacity-50 ${
                  active
                    ? 'border-[#F5A524] bg-[#F5A524]/15'
                    : 'border-white/10 bg-[#262421] hover:border-[#F5A524]/60 hover:bg-[#2c2a26]'
                }`}
              >
                <span className="text-2xl font-semibold text-white">{tc}</span>
                <span className="text-xs text-neutral-400">{label}</span>
                <span className="mt-1 font-mono text-[11px] text-neutral-500">
                  {user?.ratings?.[category] ?? 1200}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 min-h-[88px]" aria-live="polite">
          {!connected && <p className="text-sm text-neutral-400">Connecting to server…</p>}
          {searching && (
            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[#F5A524]/30 bg-[#F5A524]/5 p-4">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#F5A524] border-t-transparent" />
              <div className="text-sm">
                <p className="text-white">
                  Searching for a {searching.tc} {rated ? 'rated' : 'casual'} game… {elapsed}s
                </p>
                <p className="text-neutral-400">
                  Rating range ±{bandAt(elapsed)} (widens every 10 s)
                </p>
              </div>
              <button
                type="button"
                onClick={cancel}
                className="ml-auto rounded border border-white/15 px-3 py-1 text-sm text-neutral-300 hover:bg-white/5"
              >
                Cancel
              </button>
            </div>
          )}
          {timedOut && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/10 bg-[#262421] p-4 text-sm">
              <p className="text-neutral-300">
                No opponent found for {timedOut}. Try the computer instead?
              </p>
              <Link
                to="/play/ai"
                className="rounded bg-[#F5A524] px-3 py-1 font-semibold text-black"
              >
                Play AI
              </Link>
              <button
                type="button"
                onClick={() => join(timedOut)}
                className="text-[#F5A524] hover:underline"
              >
                Search again
              </button>
            </div>
          )}
          {error && <p className="text-sm text-red-400">{error}</p>}
        </div>
      </section>

      <aside className="space-y-4">
        <Link
          to="/play/ai"
          className="block rounded-xl border border-white/10 bg-[#1f1d1a] p-5 transition hover:border-[#F5A524]/50"
        >
          <p className="text-lg font-semibold text-white">Play the computer</p>
          <p className="text-sm text-neutral-400">Stockfish, 8 levels, runs in your browser.</p>
        </Link>
        {user && (
          <Link
            to={`/profile/${user.id}`}
            className="block rounded-xl border border-white/10 bg-[#1f1d1a] p-5 transition hover:border-[#F5A524]/50"
          >
            <p className="text-lg font-semibold text-white">Your games</p>
            <p className="text-sm text-neutral-400">Ratings, history, reviews and PGN downloads.</p>
          </Link>
        )}
      </aside>
    </main>
  );
}
