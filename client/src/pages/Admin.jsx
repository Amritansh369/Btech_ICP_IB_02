import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api.js';
import { useAuth } from '../store/auth.js';

const STATUSES = ['OPEN', 'REVIEWED', 'DISMISSED'];

export default function Admin() {
  const me = useAuth((s) => s.user);
  const [users, setUsers] = useState({ items: [], total: 0 });
  const [search, setSearch] = useState('');
  const [reports, setReports] = useState({ items: [], total: 0 });
  const [reportStatus, setReportStatus] = useState('OPEN');
  const [voidId, setVoidId] = useState('');
  const [msg, setMsg] = useState({ text: '', error: false });

  const say = (text, error = false) => setMsg({ text, error });

  const loadUsers = useCallback(() => {
    api
      .get('/admin/users', { params: { search, limit: 50 } })
      .then(setUsers, (e) => say(e.message, true));
  }, [search]);

  const loadReports = useCallback(() => {
    api
      .get('/admin/reports', { params: { status: reportStatus || undefined, limit: 50 } })
      .then(setReports, (e) => say(e.message, true));
  }, [reportStatus]);

  useEffect(() => {
    const t = setTimeout(loadUsers, 250);
    return () => clearTimeout(t);
  }, [loadUsers]);
  useEffect(loadReports, [loadReports]);

  async function toggleBan(u) {
    try {
      await api.patch(`/admin/users/${u.id}/ban`, { isBanned: !u.isBanned });
      say(`${u.name} ${u.isBanned ? 'unbanned' : 'banned'}`);
      loadUsers();
    } catch (e) {
      say(e.message, true);
    }
  }

  async function setReport(r, status) {
    try {
      await api.patch(`/admin/reports/${r._id}`, { status });
      loadReports();
    } catch (e) {
      say(e.message, true);
    }
  }

  async function voidGame(gameId) {
    if (!/^[a-f0-9]{24}$/i.test(gameId)) return say('Enter a valid game id', true);
    if (!window.confirm('Void this game and revert both players’ rating changes?')) return;
    try {
      await api.post(`/admin/games/${gameId}/void`);
      say('Game voided and ratings reverted');
      setVoidId('');
      loadReports();
      loadUsers();
    } catch (e) {
      say(e.message, true);
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
      <h1 className="text-2xl font-semibold text-white">Admin</h1>
      {msg.text && (
        <p
          role="status"
          className={`rounded border px-3 py-2 text-sm ${msg.error ? 'border-red-500/30 bg-red-500/10 text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'}`}
        >
          {msg.text}
        </p>
      )}

      <section className="rounded-xl border border-white/10 bg-[#1f1d1a] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-neutral-300">Users ({users.total})</h2>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or email"
            aria-label="Search users"
            className="ml-auto w-full max-w-xs rounded border border-white/10 bg-[#262421] px-2 py-1 text-sm outline-none focus:border-[#F5A524]"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="text-left text-xs text-neutral-500">
              <tr>
                <th className="py-2 font-normal">Name</th>
                <th className="font-normal">Email</th>
                <th className="font-normal">Role</th>
                <th className="font-normal">Bullet / Blitz / Rapid</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {users.items.map((u) => (
                <tr key={u.id} className="border-t border-white/5">
                  <td className="py-2">
                    <Link to={`/profile/${u.id}`} className="text-white hover:underline">
                      {u.name}
                    </Link>
                    {u.isBanned && <span className="ml-2 text-xs text-red-400">banned</span>}
                  </td>
                  <td className="text-neutral-400">{u.email}</td>
                  <td className="text-neutral-400">{u.role}</td>
                  <td className="font-mono text-neutral-300">
                    {u.ratings?.bullet} / {u.ratings?.blitz} / {u.ratings?.rapid}
                  </td>
                  <td className="text-right">
                    {u.id !== me?.id && (
                      <button
                        type="button"
                        onClick={() => toggleBan(u)}
                        className={
                          u.isBanned
                            ? 'btn-secondary'
                            : 'btn-secondary !border-red-500/40 !text-red-300'
                        }
                      >
                        {u.isBanned ? 'Unban' : 'Ban'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-white/10 bg-[#1f1d1a] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-neutral-300">Reports ({reports.total})</h2>
          <select
            value={reportStatus}
            onChange={(e) => setReportStatus(e.target.value)}
            aria-label="Filter reports"
            className="ml-auto rounded border border-white/10 bg-[#262421] px-2 py-1 text-sm"
          >
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        {reports.items.length === 0 ? (
          <p className="py-6 text-center text-sm text-neutral-500">No reports.</p>
        ) : (
          <ul className="space-y-2">
            {reports.items.map((r) => (
              <li key={r._id} className="rounded-lg border border-white/5 bg-[#262421] p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-white">{r.reporter?.name}</span>
                  <span className="text-neutral-500">reported</span>
                  <span className="text-white">{r.reported?.name}</span>
                  {r.reported?.isBanned && <span className="text-xs text-red-400">banned</span>}
                  <span className="ml-auto text-xs text-neutral-500">
                    {new Date(r.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="my-2 text-neutral-300">“{r.reason}”</p>
                <div className="flex flex-wrap items-center gap-2">
                  {r.game && (
                    <>
                      <Link to={`/game/${r.game._id}`} className="text-[#F5A524] hover:underline">
                        Game ({r.game.timeControl}, {r.game.status.toLowerCase()})
                      </Link>
                      {r.game.status === 'FINISHED' && (
                        <button
                          type="button"
                          onClick={() => voidGame(r.game._id)}
                          className="btn-secondary"
                        >
                          Void game
                        </button>
                      )}
                    </>
                  )}
                  <select
                    value={r.status}
                    onChange={(e) => setReport(r, e.target.value)}
                    aria-label="Report status"
                    className="ml-auto rounded border border-white/10 bg-[#1f1d1a] px-2 py-1 text-xs"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-white/10 bg-[#1f1d1a] p-4">
        <h2 className="mb-3 text-sm font-semibold text-neutral-300">Void a game by id</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            voidGame(voidId.trim());
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            value={voidId}
            onChange={(e) => setVoidId(e.target.value)}
            placeholder="Game id"
            aria-label="Game id to void"
            className="w-full max-w-sm rounded border border-white/10 bg-[#262421] px-2 py-1 font-mono text-sm outline-none focus:border-[#F5A524]"
          />
          <button type="submit" className="btn-secondary !border-red-500/40 !text-red-300">
            Void game
          </button>
        </form>
      </section>
    </main>
  );
}
