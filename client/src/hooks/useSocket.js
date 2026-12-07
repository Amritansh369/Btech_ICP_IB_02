import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../store/auth.js';
import { connectSocket } from '../socket.js';

// The shared socket for the logged-in user, plus whether it is currently connected.
export function useSocket() {
  const token = useAuth((s) => s.token);
  const socket = useMemo(() => (token ? connectSocket(token) : null), [token]);
  const [connected, setConnected] = useState(Boolean(socket?.connected));

  useEffect(() => {
    if (!socket) return undefined;
    const on = () => setConnected(true);
    const off = () => setConnected(false);
    setConnected(socket.connected);
    socket.on('connect', on);
    socket.on('disconnect', off);
    return () => {
      socket.off('connect', on);
      socket.off('disconnect', off);
    };
  }, [socket]);

  return { socket, connected };
}
