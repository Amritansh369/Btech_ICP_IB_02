import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../store/auth.js';
import { connectSocket, getSocket } from '../socket.js';
import { isMuted, setMuted } from '../utils/sound.js';

const linkClass = ({ isActive }) =>
  `rounded px-3 py-1.5 text-sm transition ${
    isActive ? 'bg-white/10 text-[#F5A524]' : 'text-neutral-300 hover:bg-white/5 hover:text-white'
  }`;

export function RequireAuth({ admin = false, children }) {
  const { token, user } = useAuth();
  const location = useLocation();
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (admin && user?.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}

function ConnectionDot() {
  const [connected, setConnected] = useState(Boolean(getSocket()?.connected));
  useEffect(() => {
    const s = getSocket();
    if (!s) return undefined;
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    setConnected(s.connected);
    s.on('connect', on);
    s.on('disconnect', off);
    return () => {
      s.off('connect', on);
      s.off('disconnect', off);
    };
  });
  return (
    <span
      title={connected ? 'Connected' : 'Offline'}
      className={`inline-block h-2 w-2 rounded-full ${connected ? 'bg-emerald-400' : 'bg-red-500'}`}
    />
  );
}

export default function Layout() {
  const { token, user, logout, fetchMe } = useAuth();
  const navigate = useNavigate();
  const [muted, setMutedState] = useState(isMuted());

  useEffect(() => {
    if (token) {
      connectSocket(token);
      fetchMe();
    }
  }, [token, fetchMe]);

  return (
    <div className="min-h-screen bg-[#161512] text-[#EEEED2]">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#1f1d1a]/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-2">
          <Link to="/" className="mr-2 flex items-center gap-2 font-semibold text-white">
            <span className="text-xl">♞</span> Gambit Arena
          </Link>
          {token && (
            <nav className="flex flex-wrap items-center gap-1">
              <NavLink to="/" end className={linkClass}>
                Play
              </NavLink>
              <NavLink to="/play/ai" className={linkClass}>
                vs AI
              </NavLink>
              {user && (
                <NavLink to={`/profile/${user.id}`} className={linkClass}>
                  Profile
                </NavLink>
              )}
              {user?.role === 'admin' && (
                <NavLink to="/admin" className={linkClass}>
                  Admin
                </NavLink>
              )}
            </nav>
          )}
          <div className="ml-auto flex items-center gap-3 text-sm">
            <button
              type="button"
              onClick={() => {
                setMuted(!muted);
                setMutedState(!muted);
              }}
              className="rounded px-2 py-1 text-neutral-400 hover:bg-white/5 hover:text-white"
              title={muted ? 'Unmute sounds' : 'Mute sounds'}
              aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
            >
              {muted ? '🔇' : '🔊'}
            </button>
            {token && user ? (
              <>
                <ConnectionDot />
                <span className="hidden text-neutral-300 sm:inline">{user.name}</span>
                <span className="hidden font-mono text-xs text-neutral-500 md:inline">
                  B {user.ratings?.bullet} · Bl {user.ratings?.blitz} · R {user.ratings?.rapid}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    navigate('/login');
                  }}
                  className="rounded border border-white/10 px-3 py-1 text-neutral-300 hover:bg-white/5"
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <NavLink to="/login" className={linkClass}>
                  Log in
                </NavLink>
                <NavLink to="/register" className={linkClass}>
                  Sign up
                </NavLink>
              </>
            )}
          </div>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
