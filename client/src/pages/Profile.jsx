import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import api from '../api.js';
import { useAuth } from '../store/auth.js';

const CATEGORIES = ['bullet', 'blitz', 'rapid'];
const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1';

function outcomeFor(game, userId) {
  const colour = String(game.white?._id ?? game.white) === userId ? 'w' : 'b';
  if (game.status === 'ABORTED') return { label: 'Aborted', cls: 'text-neutral-400', colour };
  if (game.status === 'VOIDED')
    return { label: 'Voided', cls: 'text-neutral-500 line-through', colour };
  if (game.result === '1/2-1/2') return { label: 'Draw', cls: 'text-neutral-300', colour };
  const won = (game.result === '1-0') === (colour === 'w');
  return { label: won ? 'Win' : 'Loss', cls: won ? 'text-emerald-400' : 'text-red-400', colour };
}

function opponentName(game, colour) {
  const opp = colour === 'w' ? game.black : game.white;
  if (opp?.name) return opp.name;
  if (game.aiLevel != null) return `Stockfish L${game.aiLevel}`;
  return 'Unknown';
}

async function downloadPgn(gameId) {
  const res = await fetch(`${API_URL}/games/${gameId}/pgn`);
  if (!res.ok) throw new Error('Could not download PGN');
  const blob = new Blob([await res.text()], { type: 'application/x-chess-pgn' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `gambit-${gameId}.pgn`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Profile() {
  const { id } = useParams();
  const me = useAuth((s) => s.user);
  const [profile, setProfile] = useState(null);
  const [category, setCategory] = useState('blitz');
  const [history, setHistory] = useState([]);
  const [games, setGames] = useState({ items: [], page: 1, totalPages: 1, total: 0 });
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api.get(`/users/${id}`).then(
      (d) => setProfile(d.user ?? d),
      (e) => setError(e.message)
    );
  }, [id]);

  useEffect(() => {
    api.get(`/users/${id}/rating-history`, { params: { category } }).then(
      (d) => setHistory(d.points.map((p, i) => ({ ...p, n: i + 1 }))),
      () => setHistory([])
    );
  }, [id, category]);

  useEffect(() => {
    api.get(`/users/${id}/games`, { params: { page, limit: 10 } }).then(setGames, () => {});
  }, [id, page]);

  if (error) return <main className="px-4 py-16 text-center text-red-400">{error}</main>;
  if (!profile)
    return <main className="px-4 py-16 text-center text-neutral-400">Loading profile…</main>;

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <header className="flex flex-wrap items-end gap-3">
        <h1 className="text-2xl font-semibold text-white">{profile.name}</h1>
        {profile.role === 'admin' && (
          <span className="rounded bg-[#F5A524]/20 px-2 py-0.5 text-xs text-[#F5A524]">admin</span>
        )}
        {profile.isBanned && (
          <span className="rounded bg-red-500/20 px-2 py-0.5 text-xs text-red-300">banned</span>
        )}
        {me?.id === profile.id && <span className="text-sm text-neutral-500">(you)</span>}
      </header>

      <section className="grid gap-3 sm:grid-cols-3">
        {CATEGORIES.map((c) => {
          const s = profile.stats[c];
          return (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`rounded-xl border p-4 text-left transition ${
                category === c
                  ? 'border-[#F5A524] bg-[#F5A524]/10'
                  : 'border-white/10 bg-[#1f1d1a] hover:border-white/25'
              }`}
            >
              <p className="text-xs uppercase tracking-wide text-neutral-400">{c}</p>
              <p className="font-mono text-3xl font-semibold text-white">{profile.ratings[c]}</p>
              <p className="mt-1 text-xs text-neutral-400">
                {profile.gamesPlayed[c]} games · <span className="text-emerald-400">{s.wins}W</span>{' '}
                / <span className="text-neutral-300">{s.draws}D</span> /{' '}
                <span className="text-red-400">{s.losses}L</span>
              </p>
            </button>
          );
        })}
      </section>

      <section className="rounded-xl border border-white/10 bg-[#1f1d1a] p-4">
        <h2 className="mb-3 text-sm font-semibold capitalize text-neutral-300">
          {category} rating history
        </h2>
        {history.length < 1 ? (
          <p className="py-10 text-center text-sm text-neutral-500">
            No rated {category} games yet.
          </p>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={history} margin={{ top: 8, right: 16, bottom: 0, left: -8 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="n" stroke="#777" tick={{ fontSize: 11 }} />
                <YAxis
                  stroke="#777"
                  tick={{ fontSize: 11 }}
                  domain={['dataMin - 20', 'dataMax + 20']}
                />
                <Tooltip
                  contentStyle={{
                    background: '#262421',
                    border: '1px solid rgba(255,255,255,0.1)',
                  }}
                  labelFormatter={(n) => `Game ${n}`}
                  formatter={(v, _k, item) => [
                    `${v} (${item.payload.delta >= 0 ? '+' : ''}${item.payload.delta})`,
                    'Rating',
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="rating"
                  stroke="#F5A524"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-white/10 bg-[#1f1d1a] p-4">
        <h2 className="mb-3 text-sm font-semibold text-neutral-300">Games ({games.total})</h2>
        {games.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">No finished games yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="text-left text-xs text-neutral-500">
                <tr>
                  <th className="py-2 font-normal">Result</th>
                  <th className="font-normal">Opponent</th>
                  <th className="font-normal">Time</th>
                  <th className="font-normal">Rating</th>
                  <th className="font-normal">Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {games.items.map((g) => {
                  const o = outcomeFor(g, id);
                  const d = g.ratingDelta?.[o.colour];
                  return (
                    <tr key={g._id} className="border-t border-white/5">
                      <td className={`py-2 font-medium ${o.cls}`}>
                        {o.label}
                        <span className="ml-1 text-xs font-normal text-neutral-500">
                          {g.reason?.toLowerCase().replace('_', ' ')}
                        </span>
                      </td>
                      <td className="text-neutral-200">{opponentName(g, o.colour)}</td>
                      <td className="text-neutral-400">
                        {g.timeControl}{' '}
                        {g.mode === 'AI' ? '· AI' : g.rated ? '· rated' : '· casual'}
                      </td>
                      <td
                        className={`font-mono ${d > 0 ? 'text-emerald-400' : d < 0 ? 'text-red-400' : 'text-neutral-500'}`}
                      >
                        {d ? (d > 0 ? `+${d}` : d) : '–'}
                      </td>
                      <td className="text-neutral-500">
                        {new Date(g.endedAt ?? g.createdAt).toLocaleDateString()}
                      </td>
                      <td className="space-x-3 whitespace-nowrap text-right">
                        {g.status !== 'ABORTED' && (
                          <Link to={`/review/${g._id}`} className="text-[#F5A524] hover:underline">
                            Review
                          </Link>
                        )}
                        <Link to={`/game/${g._id}`} className="text-neutral-400 hover:underline">
                          View
                        </Link>
                        <button
                          type="button"
                          onClick={() => downloadPgn(g._id).catch((e) => setError(e.message))}
                          className="text-neutral-400 hover:text-white hover:underline"
                        >
                          PGN
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {games.totalPages > 1 && (
          <div className="mt-3 flex items-center justify-end gap-3 text-sm">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="btn-secondary"
            >
              Prev
            </button>
            <span className="text-neutral-400">
              {page} / {games.totalPages}
            </span>
            <button
              type="button"
              disabled={page >= games.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="btn-secondary"
            >
              Next
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
